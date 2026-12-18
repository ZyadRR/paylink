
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
import { PaymentsModule } from './payments/payments.module';
import { BillersModule } from './billers/billers.module';
import { ReconciliationModule } from './reconciliation/reconciliation.module';
import { EventsModule } from './events/events.module';
import { HealthModule } from './health/health.module';
import { NotificationsModule } from './notifications/notifications.module';
import { SupportModule } from './support/support.module';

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
    PaymentsModule,
    BillersModule,
    ReconciliationModule,
    EventsModule,
    NotificationsModule,
    SupportModule,
    HealthModule,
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
