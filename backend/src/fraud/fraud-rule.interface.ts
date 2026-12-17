export interface FraudContext {
  customerId: string;
  verificationLevel: string;
  amount: string;
  dailyLimit: string;
  accountStatus: string;
  blockedUntil: Date | null;
  now: Date;
  recentPaymentCount: number;
  todayPaidAmount: string;
}
export interface FraudRule {
  check(context: FraudContext): Promise<void> | void;
}
export abstract class ChainedFraudRule implements FraudRule {
  private next?: FraudRule;
  setNext(rule: FraudRule): FraudRule {
    this.next = rule;
    return rule;
  }
  async check(context: FraudContext): Promise<void> {
    await this.validate(context);
    if (this.next) await this.next.check(context);
  }
  protected abstract validate(context: FraudContext): Promise<void> | void;
}
