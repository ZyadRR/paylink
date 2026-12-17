import { NotFoundException } from '@nestjs/common';
import Decimal from 'decimal.js';
import type { ServiceType } from './service-type.enum';

export interface FeeStrategy {
  calculate(amount: Decimal): string;
}

export function requiredDecimal(
  value: string | null,
  field: string,
  serviceType: ServiceType,
): Decimal {
  if (value === null) {
    throw new NotFoundException(
      `Fee rule for ${serviceType} is missing ${field}`,
    );
  }
  return new Decimal(value);
}
