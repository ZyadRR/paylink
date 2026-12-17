import { NotFoundException } from '@nestjs/common';
import type { LedgerRepository } from './domain/ledger.repository';
import type { WalletRepository } from './domain/wallet.repository';
import { BalanceBucket } from './domain/balance-bucket.enum';
import { LedgerEntryType } from './domain/ledger-entry-type.enum';
import type { LedgerEntry } from './entities/ledger-entry.entity';
import type { Wallet } from './entities/wallet.entity';
import { WalletService } from './wallet.service';
import { WalletViewService } from './wallet-view.service';

describe('WalletViewService', () => {
  let wallets: Pick<WalletRepository, 'findByUserId'>;
  let ledger: Pick<LedgerRepository, 'list'>;
  let walletService: Pick<WalletService, 'getBalance'>;
  let service: WalletViewService;
  const wallet = { walletId: '4', userId: '7' } as Wallet;

  beforeEach(() => {
    wallets = { findByUserId: jest.fn().mockResolvedValue(wallet) };
    ledger = { list: jest.fn().mockResolvedValue([]) };
    walletService = {
      getBalance: jest.fn().mockResolvedValue({
        available: '10.00',
        held: '2.00',
        total: '12.00',
      }),
    };
    service = new WalletViewService(
      wallets as WalletRepository,
      ledger as LedgerRepository,
      walletService as WalletService,
    );
  });

  it('looks up balance using the authenticated user wallet only', async () => {
    await expect(service.getBalanceForUser('7')).resolves.toEqual({
      available: '10.00',
      held: '2.00',
      total: '12.00',
    });
    expect(wallets.findByUserId).toHaveBeenCalledWith('7');
    expect(walletService.getBalance).toHaveBeenCalledWith('4');
  });

  it('reads ledger history for the authenticated user wallet only', async () => {
    const entry = {
      entryId: '1',
      walletId: '4',
      entryType: LedgerEntryType.TOPUP,
      balanceBucket: BalanceBucket.AVAILABLE,
      amount: '10.00',
    } as LedgerEntry;
    jest.mocked(ledger.list).mockResolvedValueOnce([entry]);

    await expect(service.getHistoryForUser('7')).resolves.toEqual([entry]);
    expect(wallets.findByUserId).toHaveBeenCalledWith('7');
    expect(ledger.list).toHaveBeenCalledWith('4');
  });

  it('does not read balance or history when the user has no wallet', async () => {
    jest.mocked(wallets.findByUserId).mockResolvedValueOnce(null);

    await expect(service.getBalanceForUser('404')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(walletService.getBalance).not.toHaveBeenCalled();
  });
});
