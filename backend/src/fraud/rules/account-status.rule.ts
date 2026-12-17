import { ForbiddenException } from '@nestjs/common';
import { ChainedFraudRule, FraudContext } from '../fraud-rule.interface';
export class AccountStatusRule extends ChainedFraudRule {
  protected validate(c: FraudContext): void {
    if (
      c.accountStatus !== 'ACTIVE' ||
      (c.blockedUntil && c.blockedUntil > c.now)
    )
      throw new ForbiddenException('Account is blocked');
  }
}
