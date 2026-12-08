import { Injectable } from '@nestjs/common';
import Decimal from 'decimal.js';
import type { FeeCalculation } from './domain/fee-calculation.interface';
import type { FeeRulesRepository } from './domain/fee-rules.repository';
import type { ServiceType } from './domain/service-type.enum';

@Injectable()
export class FeeService {
  constructor(private readonly rules: FeeRulesRepository) {}

  async calculate(
    serviceType: ServiceType,
    amount: string | Decimal,
    date: Date,
  ): Promise<FeeCalculation> {
    void this.rules;
    void amount;
    void date;
    return { serviceType, fee: '0.00', promotion: false };
  }
}
