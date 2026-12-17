import { BadRequestException } from '@nestjs/common';
import { parseSettlementFile } from './settlement-file.parser';

describe('parseSettlementFile', () => {
  it('parses rows, normalises amounts and status aliases', () => {
    const rows = parseSettlementFile(
      'payment_reference,biller_transaction_id,amount,status\r\nP1,TX1,100.5,settled\nP2,,20,FAILED\n',
    );
    expect(rows).toEqual([
      {
        paymentReference: 'P1',
        billerTransactionId: 'TX1',
        amount: '100.50',
        status: 'PAID',
      },
      {
        paymentReference: 'P2',
        billerTransactionId: null,
        amount: '20.00',
        status: 'FAILED',
      },
    ]);
  });

  it('accepts a header without the optional transaction column and a BOM', () => {
    const rows = parseSettlementFile(
      '\uFEFFPayment_Reference,Amount,Status\n"P,1",5,PAID',
    );
    expect(rows[0]).toMatchObject({ paymentReference: 'P,1', amount: '5.00' });
  });

  it.each([
    ['only a header', 'payment_reference,amount,status'],
    ['a missing column', 'payment_reference,amount\nP1,5'],
    ['an empty reference', 'payment_reference,amount,status\n,5,PAID'],
    ['a non-numeric amount', 'payment_reference,amount,status\nP1,abc,PAID'],
    ['a negative amount', 'payment_reference,amount,status\nP1,-5,PAID'],
    ['an unknown status', 'payment_reference,amount,status\nP1,5,MAYBE'],
  ])('rejects %s', (_name, csv) => {
    expect(() => parseSettlementFile(csv)).toThrow(BadRequestException);
  });
});
