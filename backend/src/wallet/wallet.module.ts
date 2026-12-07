import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Hold } from './entities/hold.entity';
import { LedgerEntry } from './entities/ledger-entry.entity';
import { Wallet } from './entities/wallet.entity';
import { TypeOrmLedgerRepository } from './repositories/typeorm-ledger.repository';
import { TypeOrmWalletRepository } from './repositories/typeorm-wallet.repository';
import { TypeOrmWalletTransactionRunner } from './repositories/typeorm-wallet-transaction.runner';
import {
  LEDGER_REPOSITORY,
  WALLET_REPOSITORY,
  WALLET_TRANSACTION_RUNNER,
} from './wallet.tokens';
import { WalletService } from './wallet.service';

@Module({
  imports: [TypeOrmModule.forFeature([Wallet, LedgerEntry, Hold])],
  providers: [
    WalletService,
    { provide: WALLET_REPOSITORY, useClass: TypeOrmWalletRepository },
    { provide: LEDGER_REPOSITORY, useClass: TypeOrmLedgerRepository },
    {
      provide: WALLET_TRANSACTION_RUNNER,
      useClass: TypeOrmWalletTransactionRunner,
    },
  ],
  exports: [WalletService],
})
export class WalletModule {}
