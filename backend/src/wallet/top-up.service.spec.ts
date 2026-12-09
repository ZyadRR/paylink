import { BadRequestException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { LedgerEntryType } from './domain/ledger-entry-type.enum';
import { TopUpMethod } from './domain/top-up-method.enum';
import { TopUpStatus } from './domain/top-up-status.enum';
import { TopUp } from './entities/top-up.entity';
import { WalletService } from './wallet.service';
import { WalletViewService } from './wallet-view.service';
import { TopUpService } from './top-up.service';

describe('TopUpService', () => {
  let repository: Pick<Repository<TopUp>, 'create' | 'save'> & {
    manager: { findOne: jest.Mock };
    findOne: jest.Mock;
    findOneBy: jest.Mock;
  };
  let walletService: Pick<WalletService, 'credit'>;
  let walletView: Pick<WalletViewService, 'getOwnedWallet'>;
  let service: TopUpService;
  const wallet = { walletId: '4', userId: '7' };

  beforeEach(() => {
    repository = {
      create: jest.fn((input) =>
        Object.assign(new TopUp(), input, {
          topUpId: '8',
          createdAt: new Date('2026-01-01T00:00:00Z'),
          updatedAt: new Date('2026-01-01T00:00:00Z'),
        }),
      ),
      save: jest.fn(async (topUp) => topUp as TopUp),
      findOne: jest.fn().mockResolvedValue(null),
      findOneBy: jest.fn(),
      manager: { findOne: jest.fn().mockResolvedValue(null) },
    };
    walletService = {
      credit: jest.fn().mockResolvedValue({ entryId: '19' }),
    };
    walletView = { getOwnedWallet: jest.fn().mockResolvedValue(wallet) };
    service = new TopUpService(
      repository as Repository<TopUp>,
      walletService as WalletService,
      walletView as WalletViewService,
    );
  });

  it('creates a PENDING record, credits through WalletService, then returns SUCCEEDED linked to the ledger', async () => {
    const result = await service.simulateForUser('7', {
      amount: '25.5',
      method: TopUpMethod.SIMULATED_CARD,
    });

    expect(repository.create).toHaveBeenCalledWith({
      userId: '7',
      walletId: '4',
      amount: '25.50',
      method: TopUpMethod.SIMULATED_CARD,
      status: TopUpStatus.PENDING,
      idempotencyKey: null,
    });
    expect(walletService.credit).toHaveBeenCalledWith(
      '4',
      expect.anything(),
      {
        entryType: LedgerEntryType.TOPUP,
        topupId: '8',
      },
      expect.objectContaining({
        actorUserId: '7',
        reason: 'wallet top-up',
      }),
    );
    expect(repository.findOneBy).toHaveBeenCalledWith({ topUpId: '8' });
    expect(result).toMatchObject({
      topUpId: '8',
      walletId: '4',
      amount: '25.50',
      status: TopUpStatus.SUCCEEDED,
      ledgerEntryId: '19',
    });
  });

  it('marks the top-up FAILED if the wallet credit fails', async () => {
    const failure = new Error('credit failed');
    jest.mocked(walletService.credit).mockRejectedValueOnce(failure);

    await expect(
      service.simulateForUser('7', {
        amount: '25.50',
        method: TopUpMethod.SIMULATED_CARD,
      }),
    ).rejects.toBe(failure);

    expect(repository.save).toHaveBeenCalledTimes(2);
    const failedTopUp = jest.mocked(repository.save).mock.calls[1]?.[0] as
      | TopUp
      | undefined;
    expect(failedTopUp).toBeDefined();
    expect(failedTopUp?.status).toBe(TopUpStatus.FAILED);
  });

  it.each(['0', '-1.00', '1.234', 'not-money'])(
    'rejects invalid amount %s before recording a top-up',
    async (amount) => {
      await expect(
        service.simulateForUser('7', {
          amount,
          method: TopUpMethod.SIMULATED_CARD,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repository.save).not.toHaveBeenCalled();
      expect(walletService.credit).not.toHaveBeenCalled();
    },
  );

  it('rejects a JavaScript number at runtime', async () => {
    await expect(
      service.simulateForUser('7', {
        amount: 10 as unknown as string,
        method: TopUpMethod.SIMULATED_CARD,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repository.save).not.toHaveBeenCalled();
  });
});
