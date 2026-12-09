import { BadRequestException } from '@nestjs/common';
import { PaymentStatus } from '../payment-status.enum';
import { assertPaymentTransition } from './payment-state';

describe('Payment state machine', () => {
  it('allows only the specified successful path', () => {
    expect(() =>
      assertPaymentTransition(
        PaymentStatus.INITIATED,
        PaymentStatus.FUNDS_HELD,
      ),
    ).not.toThrow();
    expect(() =>
      assertPaymentTransition(
        PaymentStatus.FUNDS_HELD,
        PaymentStatus.SENT_TO_BILLER,
      ),
    ).not.toThrow();
    expect(() =>
      assertPaymentTransition(
        PaymentStatus.SENT_TO_BILLER,
        PaymentStatus.COMPLETED,
      ),
    ).not.toThrow();
  });
  it('does not allow refund from UNKNOWN or COMPLETED', () => {
    expect(() =>
      assertPaymentTransition(PaymentStatus.UNKNOWN, PaymentStatus.REFUNDED),
    ).toThrow(BadRequestException);
    expect(() =>
      assertPaymentTransition(PaymentStatus.COMPLETED, PaymentStatus.REFUNDED),
    ).toThrow(BadRequestException);
  });
  it('allows only FAILED -> REFUNDED', () => {
    expect(() =>
      assertPaymentTransition(PaymentStatus.FAILED, PaymentStatus.REFUNDED),
    ).not.toThrow();
  });
});
