import Decimal from 'decimal.js';
import {
  InvalidMoneyAmountError,
  assertMoneyAmount,
  formatMoney,
} from './money';

describe('money helpers', () => {
  it('accepts amounts with zero, one or two decimal places', () => {
    expect(formatMoney(assertMoneyAmount('10'))).toBe('10.00');
    expect(formatMoney(assertMoneyAmount('10.5'))).toBe('10.50');
    expect(formatMoney(assertMoneyAmount('10.50'))).toBe('10.50');
  });

  it('accepts negative amounts because a ledger entry may be a debit', () => {
    expect(formatMoney(assertMoneyAmount('-1.5'))).toBe('-1.50');
  });

  it('accepts the largest amount that fits in DECIMAL(12,2)', () => {
    expect(formatMoney(assertMoneyAmount('9999999999.99'))).toBe(
      '9999999999.99',
    );
  });

  it('rejects zero because it is not a balance change', () => {
    expect(() => assertMoneyAmount('0')).toThrow(InvalidMoneyAmountError);
    expect(() => assertMoneyAmount('0.00')).toThrow(
      'Money amount must not be zero',
    );
  });

  it('rejects more than two decimal places instead of silently rounding', () => {
    expect(() => assertMoneyAmount('1.005')).toThrow(
      'Money amount must have at most 2 decimal places',
    );
  });

  it('rejects values that are not valid decimal numbers', () => {
    expect(() => assertMoneyAmount('abc')).toThrow(InvalidMoneyAmountError);
    expect(() => assertMoneyAmount('NaN')).toThrow(
      'Money amount must be finite',
    );
  });

  it('rejects JavaScript numbers so floats never enter the ledger', () => {
    expect(() => assertMoneyAmount(10 as unknown as string)).toThrow(
      InvalidMoneyAmountError,
    );
    expect(() => assertMoneyAmount(10.5 as unknown as string)).toThrow(
      'Money amount must be a string or Decimal',
    );
    expect(() => assertMoneyAmount(Number.NaN as unknown as string)).toThrow(
      InvalidMoneyAmountError,
    );
  });

  it('still accepts a Decimal instance', () => {
    expect(formatMoney(assertMoneyAmount(new Decimal('10.5')))).toBe('10.50');
  });

  it('rejects amounts that do not fit in DECIMAL(12,2)', () => {
    expect(() => assertMoneyAmount('10000000000')).toThrow(
      'Money amount is too large',
    );
  });

  it('keeps the decimal value exact', () => {
    const amount = assertMoneyAmount('0.10');
    expect(amount.equals(new Decimal('0.1'))).toBe(true);
  });
});
