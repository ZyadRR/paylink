import { Module } from '@nestjs/common';
import { AccountsModule } from './accounts/accounts.module';
import { AccountsController } from './accounts/accounts.controller';
import { AdminConfigController } from './admin-config/admin-config.controller';
import { AdminConfigModule } from './admin-config/admin-config.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { CommissionModule } from './commission/commission.module';
import { FeeModule } from './fee/fee.module';
import { LimitModule } from './limit/limit.module';
import { TopUpModule } from './wallet/top-up.module';
import { WalletModule } from './wallet/wallet.module';
import { WalletsController } from './wallet/wallets.controller';

@Module({
  imports: [
    AuthModule,
    AccountsModule,
    WalletModule,
    TopUpModule,
    FeeModule,
    CommissionModule,
    AuditModule,
    LimitModule,
    AdminConfigModule,
  ],
  controllers: [AccountsController, WalletsController, AdminConfigController],
})
export class ApiModule {}
