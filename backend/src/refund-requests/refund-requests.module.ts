import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { RefundRequest } from './entities/refund-request.entity';
import { RefundRequestsService } from './refund-requests.service';
import {
  REFUND_REQUEST_TX_RUNNER,
  REFUND_REQUESTS_REPOSITORY,
} from './refund-requests.tokens';
import { TypeOrmRefundRequestTransactionRunner } from './repositories/typeorm-refund-request-transaction.runner';
import { TypeOrmRefundRequestsRepository } from './repositories/typeorm-refund-requests.repository';

@Module({
  imports: [TypeOrmModule.forFeature([RefundRequest]), AuditModule, AuthModule],
  providers: [
    RefundRequestsService,
    {
      provide: REFUND_REQUESTS_REPOSITORY,
      useClass: TypeOrmRefundRequestsRepository,
    },
    {
      provide: REFUND_REQUEST_TX_RUNNER,
      useClass: TypeOrmRefundRequestTransactionRunner,
    },
  ],
  exports: [RefundRequestsService],
})
export class RefundRequestsModule {}
