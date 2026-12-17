import Decimal from 'decimal.js';

// The single named rounding function used by fee and commission calculations.
export function roundMoneyHalfUpToCents(value: Decimal): Decimal {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}
