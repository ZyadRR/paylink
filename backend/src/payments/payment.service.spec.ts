import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { UserRole } from '../auth/user-role.enum';
import { Payment } from './entities/payment.entity';
import { PaymentService } from './payment.service';
import { PaymentStatus } from './payment-status.enum';

const INPUT = {
  billerCode: 'ELECTROCO',
  serviceCode: 'ELECTRICITY',
  accountReference: '1000001',
};

describe('PaymentService', () => {
  let saved: Payment[];
  let payments: {
    findOne: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
    createQueryBuilder: jest.Mock;
  };
  let queryBuilder: Record<string, jest.Mock>;
  let users: { findOne: jest.Mock; save: jest.Mock };
  let wallet: { hold: jest.Mock; release: jest.Mock; charge: jest.Mock };
  let walletViews: { getOwnedWallet: jest.Mock };
  let fees: { calculate: jest.Mock };
  let limits: { getLimits: jest.Mock };
  let commission: { creditForPayment: jest.Mock };
  let fraud: { assertAllowed: jest.Mock };
  let adapter: { inquiry: jest.Mock; pay: jest.Mock; queryStatus: jest.Mock };
  let registry: { get: jest.Mock };
  let events: { publish: jest.Mock };
  let service: PaymentService;

  const customer = {
    userId: '7',
    verificationLevel: 'BASIC',
    accountStatus: 'ACTIVE',
    blockedUntil: null,
    blockReason: null,
  };

  const build = (withBillers = true, withEvents = true) =>
    new PaymentService(
      payments as never,
      users as never,
      wallet as never,
      walletViews as never,
      fees as never,
      limits as never,
      commission as never,
      fraud as never,
      (withBillers ? registry : undefined) as never,
      (withEvents ? events : undefined) as never,
    );

  const lastStatus = () => saved[saved.length - 1].status;
  const published = () =>
    events.publish.mock.calls.map((c) => (c[0] as { type: string }).type);

  beforeEach(() => {
    saved = [];
    queryBuilder = {};
    for (const name of ['select', 'where', 'andWhere']) {
      queryBuilder[name] = jest.fn(() => queryBuilder);
    }
    queryBuilder.getRawOne = jest.fn().mockResolvedValue({ sum: '0' });
    queryBuilder.getCount = jest.fn().mockResolvedValue(0);
    payments = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((p: Partial<Payment>) => Object.assign(new Payment(), p)),
      save: jest.fn((p: Payment) => {
        p.paymentId ??= '10';
        if (!saved.includes(p)) saved.push(p);
        return Promise.resolve(p);
      }),
      createQueryBuilder: jest.fn(() => queryBuilder),
    };
    users = {
      findOne: jest.fn().mockResolvedValue({ ...customer }),
      save: jest.fn((u: unknown) => Promise.resolve(u)),
    };
    wallet = {
      hold: jest.fn().mockResolvedValue({ holdId: '55' }),
      release: jest.fn().mockResolvedValue(undefined),
      charge: jest.fn().mockResolvedValue(undefined),
    };
    walletViews = {
      getOwnedWallet: jest.fn().mockResolvedValue({ walletId: '3' }),
    };
    fees = { calculate: jest.fn().mockResolvedValue({ fee: '2.50' }) };
    limits = {
      getLimits: jest.fn().mockResolvedValue({
        dailyLimit: '5000.00',
        perPaymentMin: '5.00',
        perPaymentMax: '10000.00',
      }),
    };
    commission = { creditForPayment: jest.fn().mockResolvedValue(undefined) };
    fraud = { assertAllowed: jest.fn().mockResolvedValue(undefined) };
    adapter = {
      inquiry: jest.fn().mockResolvedValue({
        billerReference: 'REF-1',
        amount: '100.00',
        currency: 'EGP',
      }),
      pay: jest
        .fn()
        .mockResolvedValue({ outcome: 'PAID', billerTransactionId: 'TX-1' }),
      queryStatus: jest.fn(),
    };
    registry = { get: jest.fn(() => adapter) };
    events = { publish: jest.fn().mockResolvedValue(undefined) };
    service = build();
  });

  describe('inquire', () => {
    it('returns amount, fee and total from the biller and the fee rules', async () => {
      await expect(service.inquire(INPUT)).resolves.toEqual({
        amount: '100.00',
        fee: '2.50',
        total: '102.50',
        billerReference: 'REF-1',
      });
    });

    it('rejects an unsupported service code', async () => {
      await expect(
        service.inquire({ ...INPUT, serviceCode: 'GAS' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('answers 503 while no biller adapters are registered', async () => {
      await expect(build(false).inquire(INPUT)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
    });
  });

  describe('pay: validation', () => {
    it.each([[''], ['   '], ['x'.repeat(129)]])(
      'requires a valid idempotency key (%j)',
      async (key) => {
        await expect(service.pay('7', key, INPUT)).rejects.toBeInstanceOf(
          BadRequestException,
        );
        expect(wallet.hold).not.toHaveBeenCalled();
      },
    );

    it('rejects an unknown customer', async () => {
      users.findOne.mockResolvedValue(null);
      await expect(service.pay('7', 'k', INPUT)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it.each([
      ['missing', null],
      ['not an agent', { role: UserRole.CUSTOMER, accountStatus: 'ACTIVE' }],
      ['blocked', { role: UserRole.AGENT, accountStatus: 'BLOCKED' }],
    ])('rejects an agent payment when the agent is %s', async (_n, agent) => {
      users.findOne
        .mockResolvedValueOnce({ ...customer })
        .mockResolvedValueOnce(agent);
      await expect(service.pay('7', 'k', INPUT, '9')).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it.each([['0'], ['-5'], ['10.123']])(
      'rejects a biller amount of %s',
      async (amount) => {
        adapter.inquiry.mockResolvedValue({
          billerReference: 'R',
          amount,
          currency: 'EGP',
        });
        await expect(service.pay('7', 'k', INPUT)).rejects.toBeInstanceOf(
          BadRequestException,
        );
        expect(wallet.hold).not.toHaveBeenCalled();
      },
    );

    it('rejects an amount outside the per-payment limits before creating anything', async () => {
      adapter.inquiry.mockResolvedValue({
        billerReference: 'R',
        amount: '4.00',
        currency: 'EGP',
      });
      await expect(service.pay('7', 'k', INPUT)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(payments.save).not.toHaveBeenCalled();
    });

    it('stops when a fraud rule rejects the payment', async () => {
      fraud.assertAllowed.mockRejectedValue(new ForbiddenException('blocked'));
      await expect(service.pay('7', 'k', INPUT)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(payments.save).not.toHaveBeenCalled();
      expect(wallet.hold).not.toHaveBeenCalled();
    });

    it('blocks the customer for 10 minutes after 5 payments in 60 seconds', async () => {
      queryBuilder.getCount.mockResolvedValue(5);
      fraud.assertAllowed.mockRejectedValue(new ForbiddenException('velocity'));

      await expect(service.pay('7', 'k', INPUT)).rejects.toBeInstanceOf(
        ForbiddenException,
      );

      const blocked = users.save.mock.calls[0][0] as {
        blockedUntil: Date;
        blockReason: string;
      };
      expect(blocked.blockReason).toBe('Velocity limit exceeded');
      expect(blocked.blockedUntil.getTime() - Date.now()).toBeGreaterThan(
        9 * 60 * 1000,
      );
      expect(fraud.assertAllowed).toHaveBeenCalledWith(
        expect.objectContaining({ recentPaymentCount: 5 }),
      );
    });
  });

  describe('pay: hard case #1, duplicate request', () => {
    it('returns the existing payment for a repeated idempotency key and does not charge again', async () => {
      const existing = Object.assign(new Payment(), {
        paymentReference: 'EXISTING',
        status: PaymentStatus.COMPLETED,
      });
      payments.findOne.mockResolvedValue(existing);

      await expect(service.pay('7', ' same-key ', INPUT)).resolves.toBe(
        existing,
      );

      expect(payments.findOne).toHaveBeenCalledWith({
        where: { customerId: '7', idempotencyKey: 'same-key' },
      });
      expect(wallet.hold).not.toHaveBeenCalled();
      expect(adapter.pay).not.toHaveBeenCalled();
      expect(events.publish).not.toHaveBeenCalled();
    });

    it('returns the winner when two identical requests race and the insert hits the unique key', async () => {
      const winner = Object.assign(new Payment(), {
        paymentReference: 'WINNER',
      });
      payments.findOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(winner);
      payments.save.mockRejectedValueOnce(new Error('duplicate key'));

      await expect(service.pay('7', 'k', INPUT)).resolves.toBe(winner);

      expect(wallet.hold).not.toHaveBeenCalled();
    });

    it('rethrows a save error when there is no winner', async () => {
      payments.save.mockRejectedValueOnce(new Error('db down'));
      await expect(service.pay('7', 'k', INPUT)).rejects.toThrow('db down');
    });
  });

  describe('pay: outcomes', () => {
    it('completes: hold, call biller, charge, COMPLETED, event', async () => {
      const result = await service.pay('7', 'k', INPUT);

      expect(wallet.hold).toHaveBeenCalledWith(
        '3',
        '102.50',
        '10',
        expect.anything(),
      );
      expect(adapter.pay).toHaveBeenCalledWith(
        expect.objectContaining({
          billerReference: 'REF-1',
          amount: '100.00',
          currency: 'EGP',
        }),
      );
      expect(wallet.charge).toHaveBeenCalledWith('55', expect.anything());
      expect(wallet.release).not.toHaveBeenCalled();
      expect(result).toMatchObject({
        status: PaymentStatus.COMPLETED,
        holdId: '55',
        billerTransactionId: 'TX-1',
        amount: '100.00',
        feeAmount: '2.50',
        totalAmount: '102.50',
      });
      expect(commission.creditForPayment).not.toHaveBeenCalled();
      expect(published()).toEqual(['PaymentCompleted']);
    });

    it('pays the agent commission when an agent makes the payment', async () => {
      users.findOne
        .mockResolvedValueOnce({ ...customer })
        .mockResolvedValueOnce({
          role: UserRole.AGENT,
          accountStatus: 'ACTIVE',
        });
      walletViews.getOwnedWallet
        .mockResolvedValueOnce({ walletId: '3' })
        .mockResolvedValueOnce({ walletId: '88' });

      const result = await service.pay('7', 'k', INPUT, '9');

      expect(result.agentId).toBe('9');
      expect(commission.creditForPayment).toHaveBeenCalledWith(
        '10',
        '88',
        '2.50',
      );
    });

    // Hard case #3 (payment side): the biller rejects, funds are released, customer is told.
    it('releases the hold and refunds when the biller rejects the payment', async () => {
      adapter.pay.mockResolvedValue({
        outcome: 'FAILED',
        reasonCode: 'AMOUNT_TOO_HIGH',
        message: 'Amount exceeds bill',
      });

      const result = await service.pay('7', 'k', INPUT);

      expect(wallet.release).toHaveBeenCalledWith('55', expect.anything());
      expect(wallet.charge).not.toHaveBeenCalled();
      expect(result).toMatchObject({
        status: PaymentStatus.REFUNDED,
        failureCode: 'AMOUNT_TOO_HIGH',
        failureMessage: 'Amount exceeds bill',
      });
      expect(published()).toEqual(['PaymentFailed']);
    });

    it('goes to UNKNOWN when the biller only accepted the payment (async biller)', async () => {
      adapter.pay.mockResolvedValue({
        outcome: 'ACCEPTED',
        billerTransactionId: 'TX-A',
      });

      const result = await service.pay('7', 'k', INPUT);

      expect(result).toMatchObject({
        status: PaymentStatus.UNKNOWN,
        billerTransactionId: 'TX-A',
      });
      expect(wallet.charge).not.toHaveBeenCalled();
      expect(wallet.release).not.toHaveBeenCalled();
      expect(published()).toEqual(['PaymentUnknown']);
    });

    it('goes to UNKNOWN (never an automatic refund) when the biller call throws', async () => {
      adapter.pay.mockRejectedValue(new Error('connection reset'));

      const result = await service.pay('7', 'k', INPUT);

      expect(result.status).toBe(PaymentStatus.UNKNOWN);
      expect(wallet.release).not.toHaveBeenCalled();
      expect(wallet.charge).not.toHaveBeenCalled();
      expect(published()).toEqual(['PaymentUnknown']);
    });

    it('marks the payment REJECTED and rethrows when the wallet cannot hold the funds', async () => {
      wallet.hold.mockRejectedValue(
        new BadRequestException('Insufficient funds'),
      );

      await expect(service.pay('7', 'k', INPUT)).rejects.toBeInstanceOf(
        BadRequestException,
      );

      expect(lastStatus()).toBe(PaymentStatus.REJECTED);
      expect(saved[0].failureMessage).toBe('Insufficient funds');
      expect(adapter.pay).not.toHaveBeenCalled();
      expect(events.publish).not.toHaveBeenCalled();
    });

    it('still completes the payment when no event publisher is registered', async () => {
      const result = await build(true, false).pay('7', 'k', INPUT);
      expect(result.status).toBe(PaymentStatus.COMPLETED);
    });
  });

  // Hard case #2: ElectroCo answers after 12 s, our timeout is 10 s.
  describe('pay: hard case #2, slow biller', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('becomes UNKNOWN after 10 s and the funds stay held, no charge and no release', async () => {
      adapter.pay.mockImplementation(
        () =>
          new Promise((resolve) =>
            setTimeout(
              () => resolve({ outcome: 'PAID', billerTransactionId: 'LATE' }),
              12_000,
            ),
          ),
      );

      const pending = service.pay('7', 'k', INPUT);
      await jest.advanceTimersByTimeAsync(10_000);
      const result = await pending;

      expect(result.status).toBe(PaymentStatus.UNKNOWN);
      expect(wallet.hold).toHaveBeenCalledTimes(1);
      expect(wallet.release).not.toHaveBeenCalled();
      expect(wallet.charge).not.toHaveBeenCalled();
      expect(published()).toEqual(['PaymentUnknown']);
    });
  });

  describe('resolveUnknown', () => {
    const unknownPayment = (extra: Partial<Payment> = {}) =>
      Object.assign(new Payment(), {
        paymentId: '10',
        paymentReference: 'PAY-U',
        billerCode: 'ELECTROCO',
        status: PaymentStatus.UNKNOWN,
        holdId: '55',
        agentId: null,
        feeAmount: '2.50',
        ...extra,
      });

    it('throws 404 when there is no UNKNOWN payment with that reference', async () => {
      await expect(service.resolveUnknown('NOPE')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('keeps the payment UNKNOWN while the biller is still pending', async () => {
      const payment = unknownPayment();
      payments.findOne.mockResolvedValue(payment);
      adapter.queryStatus.mockResolvedValue({ outcome: 'PENDING' });

      const result = await service.resolveUnknown('PAY-U');

      expect(result.status).toBe(PaymentStatus.UNKNOWN);
      expect(result.lastBillerCheckAt).toBeInstanceOf(Date);
      expect(wallet.charge).not.toHaveBeenCalled();
      expect(wallet.release).not.toHaveBeenCalled();
    });

    it('charges and completes when the biller later confirms payment', async () => {
      payments.findOne.mockResolvedValue(unknownPayment());
      adapter.queryStatus.mockResolvedValue({
        outcome: 'PAID',
        billerTransactionId: 'TX-L',
      });

      const result = await service.resolveUnknown('PAY-U');

      expect(wallet.charge).toHaveBeenCalledWith(
        '55',
        expect.objectContaining({ actorUserId: null }),
      );
      expect(result).toMatchObject({
        status: PaymentStatus.COMPLETED,
        billerTransactionId: 'TX-L',
      });
      expect(published()).toEqual(['PaymentCompleted']);
    });

    it('pays the agent commission when a late confirmation completes an agent payment', async () => {
      payments.findOne.mockResolvedValue(unknownPayment({ agentId: '9' }));
      adapter.queryStatus.mockResolvedValue({
        outcome: 'PAID',
        billerTransactionId: 'TX-L',
      });
      walletViews.getOwnedWallet.mockResolvedValue({ walletId: '88' });

      await service.resolveUnknown('PAY-U');

      expect(commission.creditForPayment).toHaveBeenCalledWith(
        '10',
        '88',
        '2.50',
      );
    });

    it('releases the hold and refunds when the biller later confirms failure', async () => {
      payments.findOne.mockResolvedValue(unknownPayment());
      adapter.queryStatus.mockResolvedValue({
        outcome: 'FAILED',
        reasonCode: 'REJECTED',
        message: 'no such account',
      });

      const result = await service.resolveUnknown('PAY-U');

      expect(wallet.release).toHaveBeenCalledWith(
        '55',
        expect.objectContaining({ actorUserId: null }),
      );
      expect(result).toMatchObject({
        status: PaymentStatus.REFUNDED,
        failureCode: 'REJECTED',
      });
      expect(published()).toEqual(['PaymentFailed']);
    });

    it('does not touch the wallet when the payment has no hold', async () => {
      payments.findOne.mockResolvedValue(unknownPayment({ holdId: null }));
      adapter.queryStatus.mockResolvedValue({
        outcome: 'FAILED',
        reasonCode: 'X',
        message: 'y',
      });

      await service.resolveUnknown('PAY-U');

      expect(wallet.release).not.toHaveBeenCalled();
    });
  });

  describe('getByReference', () => {
    it('returns a payment owned by the user', async () => {
      const payment = Object.assign(new Payment(), { paymentReference: 'P' });
      payments.findOne.mockResolvedValue(payment);
      await expect(service.getByReference('P', '7')).resolves.toBe(payment);
      expect(payments.findOne).toHaveBeenCalledWith({
        where: { paymentReference: 'P', customerId: '7' },
      });
    });

    it("answers 404 for someone else's or a missing payment", async () => {
      await expect(service.getByReference('P', '8')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });
});