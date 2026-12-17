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
import { RefundRequestsController } from './refund-requests/refund-requests.controller';
import { RefundRequestsModule } from './refund-requests/refund-requests.module';
import { TopUpModule } from './wallet/top-up.module';
import { WalletModule } from './wallet/wallet.module';
import { WalletsController } from './wallet/wallets.controller';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { DatabaseModule } from './database/database.module';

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
    RefundRequestsModule,
    DatabaseModule,
  ],
  controllers: [
    AccountsController,
    WalletsController,
    AdminConfigController,
    RefundRequestsController,
    AppController,
  ],
  providers: [AppService],
})
export class ApiModule {}
