import { TooManyRequestsException } from '../too-many-requests.exception';
import { ChainedFraudRule, FraudContext } from '../fraud-rule.interface';
export class VelocityRule extends ChainedFraudRule {
  protected validate(c: FraudContext): void {
    if (c.recentPaymentCount >= 5)
      throw new TooManyRequestsException(
        'More than 5 payments in 60 seconds is not allowed',
      );
  }
}
