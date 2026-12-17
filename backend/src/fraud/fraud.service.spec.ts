import {
  BadRequestException,
  ForbiddenException,

} from '@nestjs/common';
import { TooManyRequestsException } from './too-many-requests.exception';
import { FraudService } from './fraud.service';
const context = (overrides = {}) => ({
  customerId: '1',
  verificationLevel: 'BASIC',
  amount: '100.00',
  dailyLimit: '5000.00',
  accountStatus: 'ACTIVE',
  blockedUntil: null,
  now: new Date('2026-12-09T10:00:00Z'),
  recentPaymentCount: 0,
  todayPaidAmount: '0.00',
  ...overrides,
});
describe('FraudService chain', () => {
  const service = new FraudService();
  it('accepts a valid payment', async () => {
    await expect(service.assertAllowed(context())).resolves.toBeUndefined();
  });
  it('enforces single and daily limits', async () => {
    await expect(
      service.assertAllowed(context({ amount: '10001' })),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.assertAllowed(context({ todayPaidAmount: '4950' })),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
  it('rejects blocked accounts and velocity abuse', async () => {
    await expect(
      service.assertAllowed(context({ accountStatus: 'BLOCKED' })),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.assertAllowed(context({ recentPaymentCount: 5 })),
    ).rejects.toBeInstanceOf(TooManyRequestsException);
  });
});
