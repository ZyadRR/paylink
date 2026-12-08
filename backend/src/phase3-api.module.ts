import { Module } from '@nestjs/common';
import { AccountsModule } from './accounts/accounts.module';
import { AccountsController } from './accounts/accounts.controller';
import { AuthModule } from './auth/auth.module';
import { TopUpModule } from './wallet/top-up.module';
import { WalletModule } from './wallet/wallet.module';
import { WalletsController } from './wallet/wallets.controller';

@Module({
  imports: [AuthModule, AccountsModule, WalletModule, TopUpModule],
  controllers: [AccountsController, WalletsController],
})
export class Phase3ApiModule {}
