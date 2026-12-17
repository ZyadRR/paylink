import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import {
  ReconciliationDifference,
  ReconciliationPaymentSnapshot,
  ReconciliationRun,
} from './entities/reconciliation.entity';
import { ReconciliationConsumer } from './reconciliation.consumer';
import { ReconciliationController } from './reconciliation.controller';
import { ReconciliationService } from './reconciliation.service';
import { RECONCILIATION_REPOSITORY } from './reconciliation.tokens';
import { TypeOrmReconciliationRepository } from './repositories/typeorm-reconciliation.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ReconciliationPaymentSnapshot,
      ReconciliationRun,
      ReconciliationDifference,
    ]),
    AuditModule,
    AuthModule,
  ],
  controllers: [ReconciliationController],
  providers: [
    ReconciliationService,
    ReconciliationConsumer,
    {
      provide: RECONCILIATION_REPOSITORY,
      useClass: TypeOrmReconciliationRepository,
    },
  ],
  exports: [ReconciliationService],
})
export class ReconciliationModule {}
