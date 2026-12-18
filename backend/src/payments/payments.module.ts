import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../accounts/entities/user.entity';
import { WalletModule } from '../wallet/wallet.module';
import { FeeModule } from '../fee/fee.module';
import { LimitModule } from '../limit/limit.module';
import { CommissionModule } from '../commission/commission.module';
import { FraudService } from '../fraud/fraud.service';
import { Payment } from './entities/payment.entity';
import { PaymentsController } from './payments.controller';
import { PaymentService } from './payment.service';
import { AuthModule } from '../auth/auth.module';
import { BillersModule } from '../billers/billers.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Payment, User]),
    WalletModule,
    FeeModule,
    LimitModule,
    CommissionModule,
    AuthModule,
    BillersModule,
  ],
  controllers: [PaymentsController],
  providers: [PaymentService, FraudService],
  exports: [PaymentService],
})
export class PaymentsModule {}
