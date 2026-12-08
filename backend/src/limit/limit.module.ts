import { Module } from '@nestjs/common';
import type { LimitRulesRepository } from './domain/limit-rules.repository';
import { LimitService } from './limit.service';
import { LIMIT_RULES_REPOSITORY } from './limit.tokens';

const stubLimitRulesRepository: LimitRulesRepository = {
  async findByLevel() {
    return null;
  },
  async findAll() {
    return [];
  },
};

@Module({
  providers: [
    LimitService,
    { provide: LIMIT_RULES_REPOSITORY, useValue: stubLimitRulesRepository },
  ],
  exports: [LimitService],
})
export class LimitModule {}
