import { compareSettlement } from './compare-settlement';
import type { PaymentSnapshot, SettlementRow } from './reconciliation.types';

const snap = (
  paymentReference: string,
  status: string,
  amount = '100.00',
): PaymentSnapshot => ({
  paymentReference,
  billerCode: 'ELECTROCO',
  amount,
  status,
  billerTransactionId: null,
  lastEventType: 'PaymentCompleted',
  lastEventAt: new Date('2026-12-10T10:00:00Z'),
});

const row = (
  paymentReference: string,
  status: 'PAID' | 'FAILED',
  amount = '100.00',
): SettlementRow => ({
  paymentReference,
  billerTransactionId: 'B',
  amount,
  status,
});

describe('compareSettlement', () => {
  it('matches payments that agree on status and amount', () => {
    const result = compareSettlement(
      [row('A', 'PAID'), row('B', 'FAILED')],
      [snap('A', 'COMPLETED'), snap('B', 'FAILED')],
    );
    expect(result).toEqual({ matchedRows: 2, differences: [] });
  });

  // Hard case #7
  it('flags a payment we have as FAILED but the biller settled as PAID', () => {
    const { differences, matchedRows } = compareSettlement(
      [row('P1', 'PAID', '80.00')],
      [snap('P1', 'FAILED', '80.00')],
    );
    expect(matchedRows).toBe(0);
    expect(differences).toEqual([
      expect.objectContaining({
        type: 'FAILED_HERE_PAID_AT_BILLER',
        paymentReference: 'P1',
        ourStatus: 'FAILED',
        billerStatus: 'PAID',
        flaggedForSupport: true,
      }),
    ]);
  });

  it('flags UNKNOWN here but PAID at the biller', () => {
    const { differences } = compareSettlement(
      [row('P1', 'PAID')],
      [snap('P1', 'UNKNOWN')],
    );
    expect(differences[0].type).toBe('UNKNOWN_HERE_PAID_AT_BILLER');
  });

  it('flags COMPLETED here but FAILED at the biller', () => {
    const { differences } = compareSettlement(
      [row('P1', 'FAILED')],
      [snap('P1', 'COMPLETED')],
    );
    expect(differences[0].type).toBe('COMPLETED_HERE_FAILED_AT_BILLER');
  });

  it('compares amounts as exact decimals', () => {
    const same = compareSettlement(
      [row('P1', 'PAID', '100.0')],
      [snap('P1', 'COMPLETED', '100.00')],
    );
    expect(same.differences).toEqual([]);

    const different = compareSettlement(
      [row('P1', 'PAID', '100.01')],
      [snap('P1', 'COMPLETED', '100.00')],
    );
    expect(different.differences[0]).toMatchObject({
      type: 'AMOUNT_MISMATCH',
      ourAmount: '100.00',
      billerAmount: '100.01',
    });
  });

  it('flags a settlement row we do not know', () => {
    const { differences } = compareSettlement([row('X', 'PAID')], []);
    expect(differences[0]).toMatchObject({
      type: 'MISSING_IN_OUR_SYSTEM',
      ourStatus: null,
    });
  });

  it('flags a completed payment missing from the settlement file', () => {
    const { differences } = compareSettlement(
      [row('A', 'PAID')],
      [snap('A', 'COMPLETED')],
      [snap('A', 'COMPLETED'), snap('LOST', 'COMPLETED')],
    );
    expect(differences).toEqual([
      expect.objectContaining({
        type: 'MISSING_IN_SETTLEMENT',
        paymentReference: 'LOST',
      }),
    ]);
  });

  it('reports a duplicated settlement row once, without flagging support', () => {
    const { differences, matchedRows } = compareSettlement(
      [row('A', 'PAID'), row('A', 'PAID')],
      [snap('A', 'COMPLETED')],
    );
    expect(matchedRows).toBe(1);
    expect(differences).toEqual([
      expect.objectContaining({
        type: 'DUPLICATE_SETTLEMENT_ROW',
        flaggedForSupport: false,
      }),
    ]);
  });
});
