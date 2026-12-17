import type { CommissionStatus } from './commission-status.enum';

export interface NewCommission {
  paymentId: string;
  agentWalletId: string;
  feeAmount: string;
  amount: string;
}

export interface CommissionRecord extends NewCommission {
  commissionId: string;
  status: CommissionStatus;
}

export interface LedgerCreditRef {
  entryId: string;
}

export interface CommissionRepository {
  findByPayment(paymentId: string): Promise<CommissionRecord | null>;
  createPending(input: NewCommission): Promise<CommissionRecord>;
  save(record: CommissionRecord): Promise<CommissionRecord>;
  findLedgerCredit(commissionId: string): Promise<LedgerCreditRef | null>;
}
