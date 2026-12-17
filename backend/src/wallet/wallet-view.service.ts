import { Injectable, Inject, NotFoundException } from '@nestjs/common';
import type { LedgerRepository } from './domain/ledger.repository';
import type { WalletRepository } from './domain/wallet.repository';
import type { LedgerEntry } from './entities/ledger-entry.entity';
import type { Wallet } from './entities/wallet.entity';
import { LEDGER_REPOSITORY, WALLET_REPOSITORY } from './wallet.tokens';
import { WalletService, type WalletBalance } from './wallet.service';

@Injectable()
export class WalletViewService {
  constructor(
    @Inject(WALLET_REPOSITORY)
    private readonly wallets: WalletRepository,
    @Inject(LEDGER_REPOSITORY)
    private readonly ledger: LedgerRepository,
    private readonly walletService: WalletService,
  ) {}

  async getOwnedWallet(userId: string): Promise<Wallet> {
    const wallet = await this.wallets.findByUserId(userId);

    if (!wallet) {
      throw new NotFoundException('Wallet not found');
    }

    return wallet;
  }

  async getBalanceForUser(userId: string): Promise<WalletBalance> {
    const wallet = await this.getOwnedWallet(userId);
    return this.walletService.getBalance(wallet.walletId);
  }

  async getHistoryForUser(userId: string): Promise<LedgerEntry[]> {
    const wallet = await this.getOwnedWallet(userId);
    return this.ledger.list(wallet.walletId);
  }
}
