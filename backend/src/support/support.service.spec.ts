import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { User } from '../accounts/entities/user.entity';
import type { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';
import type { Payment } from '../payments/entities/payment.entity';
import { SupportService } from './support.service';

function makeUser(overrides: Partial<User> = {}): User {
  return {
    userId: '5',
    accountStatus: 'ACTIVE',
    blockReason: null,
    blockedUntil: null,
    ...overrides,
  } as User;
}

describe('SupportService', () => {
  let payments: { find: jest.Mock; findOne: jest.Mock };
  let users: { findOne: jest.Mock; save: jest.Mock };
  let notifications: { getForPayment: jest.Mock };
  let audit: { record: jest.Mock };
  let service: SupportService;

  beforeEach(() => {
    payments = { find: jest.fn().mockResolvedValue([]), findOne: jest.fn() };
    users = {
      findOne: jest.fn(),
      save: jest.fn((u: User) => Promise.resolve(u)),
    };
    notifications = { getForPayment: jest.fn().mockResolvedValue([]) };
    audit = { record: jest.fn().mockResolvedValue({}) };
    service = new SupportService(
      payments as unknown as Repository<Payment>,
      users as unknown as Repository<User>,
      notifications as unknown as NotificationsService,
      audit as unknown as AuditService,
    );
  });

  describe('searchPayments', () => {
    it('filters by reference, customer and status, newest first', async () => {
      await service.searchPayments({
        reference: ' PAY-1 ',
        customerId: '7',
        status: 'FAILED',
      });
      expect(payments.find).toHaveBeenCalledWith({
        where: { paymentReference: 'PAY-1', customerId: '7', status: 'FAILED' },
        order: { createdAt: 'DESC' },
        take: 50,
      });
    });

    it('applies a date range and a custom limit', async () => {
      await service.searchPayments({
        from: '2026-12-01T00:00:00Z',
        to: '2026-12-31T00:00:00Z',
        limit: 10,
      });
      const arg = payments.find.mock.calls[0][0] as {
        where: { createdAt: unknown };
        take: number;
      };
      expect(arg.where.createdAt).toBeDefined();
      expect(arg.take).toBe(10);
    });

    it('supports open-ended ranges', async () => {
      await service.searchPayments({ from: '2026-12-01T00:00:00Z' });
      await service.searchPayments({ to: '2026-12-01T00:00:00Z' });
      expect(payments.find).toHaveBeenCalledTimes(2);
    });

    it.each([
      ['an invalid date', { from: 'bad' }],
      [
        'a reversed range',
        { from: '2026-12-02T00:00:00Z', to: '2026-12-01T00:00:00Z' },
      ],
    ])('rejects %s', (_n, query) => {
      expect(() => service.searchPayments(query)).toThrow(BadRequestException);
    });
  });

  describe('getPaymentHistory', () => {
    it('returns the payment with its notifications', async () => {
      payments.findOne.mockResolvedValue({ paymentReference: 'PAY-1' });
      notifications.getForPayment.mockResolvedValue([{ channel: 'SMS' }]);

      await expect(service.getPaymentHistory('PAY-1')).resolves.toEqual({
        payment: { paymentReference: 'PAY-1' },
        notifications: [{ channel: 'SMS' }],
      });
    });

    it('throws 404 for an unknown reference', async () => {
      payments.findOne.mockResolvedValue(null);
      await expect(service.getPaymentHistory('X')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('blockAccount', () => {
    it('blocks the account and records who, when and why in the audit log', async () => {
      users.findOne.mockResolvedValue(makeUser());

      const result = await service.blockAccount(
        '5',
        { reason: ' Fraud suspected ' },
        '99',
      );

      expect(result).toMatchObject({
        accountStatus: 'BLOCKED',
        blockReason: 'Fraud suspected',
      });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUserId: '99',
          action: 'ACCOUNT_BLOCKED',
          entityId: '5',
          reason: 'Fraud suspected',
          before: expect.objectContaining({ accountStatus: 'ACTIVE' }),
          after: expect.objectContaining({ accountStatus: 'BLOCKED' }),
        }),
      );
    });

    it('accepts a future block expiry', async () => {
      users.findOne.mockResolvedValue(makeUser());
      const until = new Date(Date.now() + 86_400_000).toISOString();

      const result = await service.blockAccount(
        '5',
        { reason: 'abc', until },
        '99',
      );

      expect(result.blockedUntil).toEqual(new Date(until));
    });

    it.each([
      ['a past expiry', { reason: 'abc', until: '2020-01-01T00:00:00Z' }],
      ['an invalid expiry', { reason: 'abc', until: 'nope' }],
    ])('rejects %s', async (_n, input) => {
      users.findOne.mockResolvedValue(makeUser());
      await expect(
        service.blockAccount('5', input, '99'),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(users.save).not.toHaveBeenCalled();
    });

    it('does not let someone block themselves', async () => {
      await expect(
        service.blockAccount('5', { reason: 'abc' }, '5'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects an already blocked account, a missing user and a bad id', async () => {
      users.findOne.mockResolvedValueOnce(
        makeUser({ accountStatus: 'BLOCKED' }),
      );
      await expect(
        service.blockAccount('5', { reason: 'abc' }, '99'),
      ).rejects.toBeInstanceOf(ConflictException);

      users.findOne.mockResolvedValueOnce(null);
      await expect(
        service.blockAccount('5', { reason: 'abc' }, '99'),
      ).rejects.toBeInstanceOf(NotFoundException);

      await expect(
        service.blockAccount('x', { reason: 'abc' }, '99'),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  describe('unblockAccount', () => {
    it('restores the account and audits it', async () => {
      users.findOne.mockResolvedValue(
        makeUser({
          accountStatus: 'BLOCKED',
          blockReason: 'Fraud',
          blockedUntil: new Date(),
        }),
      );

      const result = await service.unblockAccount('5', ' Verified ', '99');

      expect(result).toMatchObject({
        accountStatus: 'ACTIVE',
        blockReason: null,
        blockedUntil: null,
      });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'ACCOUNT_UNBLOCKED',
          reason: 'Verified',
          actorUserId: '99',
        }),
      );
    });

    it('rejects an account that is not blocked', async () => {
      users.findOne.mockResolvedValue(makeUser());
      await expect(
        service.unblockAccount('5', 'abc', '99'),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });
});
