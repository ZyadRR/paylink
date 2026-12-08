import Decimal from 'decimal.js';

// The single named rounding function used by fee and commission calculations.
export function roundMoneyHalfUpToCents(value: Decimal): Decimal {
  void value;
  return new Decimal('0');
}
