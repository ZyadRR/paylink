import Decimal from 'decimal.js';
import { roundMoneyHalfUpToCents } from './rounding';

describe('roundMoneyHalfUpToCents', () => {
  it('rounds 1.005 up to 1.01 (not banker\'s rounding)', () => {
    expect(roundMoneyHalfUpToCents(new Decimal('1.005')).toFixed(2)).toBe('1.01');
  });

  it('rounds 1.004 down to 1.00', () => {
    expect(roundMoneyHalfUpToCents(new Decimal('1.004')).toFixed(2)).toBe('1.00');
  });

  it('rounds 2.675 up to 2.68', () => {
    expect(roundMoneyHalfUpToCents(new Decimal('2.675')).toFixed(2)).toBe('2.68');
  });

  it('rounds 0.005 up to 0.01', () => {
    expect(roundMoneyHalfUpToCents(new Decimal('0.005')).toFixed(2)).toBe('0.01');
  });
});
