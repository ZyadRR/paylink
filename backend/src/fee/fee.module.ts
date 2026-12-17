import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FeeRule } from './entities/fee-rule.entity';
import { FeeRuleTier } from './entities/fee-rule-tier.entity';
import { Promotion } from './entities/promotion.entity';
import { FeeService } from './fee.service';
import { FEE_RULES_REPOSITORY } from './fee.tokens';
import { TypeOrmFeeRulesRepository } from './repositories/typeorm-fee-rules.repository';

@Module({
  imports: [TypeOrmModule.forFeature([FeeRule, FeeRuleTier, Promotion])],
  providers: [
    FeeService,
    { provide: FEE_RULES_REPOSITORY, useClass: TypeOrmFeeRulesRepository },
  ],
  exports: [FeeService],
})
export class FeeModule {}
