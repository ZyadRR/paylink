import { BadRequestException } from '@nestjs/common';
import { PaymentStatus } from '../payment-status.enum';

const transitions: Record<PaymentStatus, readonly PaymentStatus[]> = {
  [PaymentStatus.INITIATED]: [PaymentStatus.FUNDS_HELD, PaymentStatus.REJECTED],
  [PaymentStatus.FUNDS_HELD]: [PaymentStatus.SENT_TO_BILLER],
  [PaymentStatus.SENT_TO_BILLER]: [
    PaymentStatus.COMPLETED,
    PaymentStatus.FAILED,
    PaymentStatus.UNKNOWN,
  ],
  [PaymentStatus.UNKNOWN]: [PaymentStatus.COMPLETED, PaymentStatus.FAILED],
  [PaymentStatus.FAILED]: [PaymentStatus.REFUNDED],
  [PaymentStatus.COMPLETED]: [],
  [PaymentStatus.REJECTED]: [],
  [PaymentStatus.REFUNDED]: [],
};

export function assertPaymentTransition(
  from: PaymentStatus,
  to: PaymentStatus,
): void {
  if (!transitions[from]?.includes(to)) {
    throw new BadRequestException(
      `Invalid payment transition: ${from} -> ${to}`,
    );
  }
}

export function allowedPaymentTransitions(
  status: PaymentStatus,
): readonly PaymentStatus[] {
  return transitions[status];
}
