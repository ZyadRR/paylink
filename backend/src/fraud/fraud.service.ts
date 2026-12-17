import { Injectable } from '@nestjs/common';
import { FraudContext } from './fraud-rule.interface';
import { AccountStatusRule } from './rules/account-status.rule';
import { AmountLimitRule } from './rules/amount-limit.rule';
import { VelocityRule } from './rules/velocity.rule';
@Injectable()
export class FraudService {
  async assertAllowed(context: FraudContext): Promise<void> {
    const account = new AccountStatusRule();
    const amount = new AmountLimitRule();
    const velocity = new VelocityRule();
    account.setNext(amount);
    amount.setNext(velocity);
    await account.check(context);
  }
}
