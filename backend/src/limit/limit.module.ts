import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LimitRule } from './entities/limit-rule.entity';
import { LimitService } from './limit.service';
import { LIMIT_RULES_REPOSITORY } from './limit.tokens';
import { TypeOrmLimitRulesRepository } from './repositories/typeorm-limit-rules.repository';

@Module({
  imports: [TypeOrmModule.forFeature([LimitRule])],
  providers: [
    LimitService,
    { provide: LIMIT_RULES_REPOSITORY, useClass: TypeOrmLimitRulesRepository },
  ],
  exports: [LimitService],
})
export class LimitModule {}
