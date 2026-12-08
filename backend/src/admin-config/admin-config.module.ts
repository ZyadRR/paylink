import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { FeeRuleTier } from '../fee/entities/fee-rule-tier.entity';
import { FeeRule } from '../fee/entities/fee-rule.entity';
import { Promotion } from '../fee/entities/promotion.entity';
import { LimitRule } from '../limit/entities/limit-rule.entity';
import { AdminConfigService } from './admin-config.service';
import {
  ADMIN_CONFIG_REPOSITORY,
  ADMIN_CONFIG_TX_RUNNER,
} from './admin-config.tokens';
import { TypeOrmAdminConfigTransactionRunner } from './repositories/typeorm-admin-config-transaction.runner';
import { TypeOrmAdminConfigRepository } from './repositories/typeorm-admin-config.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([FeeRule, FeeRuleTier, Promotion, LimitRule]),
    AuditModule,
    AuthModule,
  ],
  providers: [
    AdminConfigService,
    {
      provide: ADMIN_CONFIG_REPOSITORY,
      useClass: TypeOrmAdminConfigRepository,
    },
    {
      provide: ADMIN_CONFIG_TX_RUNNER,
      useClass: TypeOrmAdminConfigTransactionRunner,
    },
  ],
  exports: [AdminConfigService],
})
export class AdminConfigModule {}
