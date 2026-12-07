import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LedgerEntry } from './entities/ledger-entry.entity';
import { Wallet } from './entities/wallet.entity';
import { TypeOrmLedgerRepository } from './repositories/typeorm-ledger.repository';
import { TypeOrmWalletRepository } from './repositories/typeorm-wallet.repository';
import { LEDGER_REPOSITORY, WALLET_REPOSITORY } from './wallet.tokens';
import { WalletService } from './wallet.service';

@Module({
  imports: [TypeOrmModule.forFeature([Wallet, LedgerEntry])],
  providers: [
    WalletService,
    { provide: WALLET_REPOSITORY, useClass: TypeOrmWalletRepository },
    { provide: LEDGER_REPOSITORY, useClass: TypeOrmLedgerRepository },
  ],
  exports: [WalletService],
})
export class WalletModule {}
