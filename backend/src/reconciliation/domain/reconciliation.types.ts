export type SettlementStatus = 'PAID' | 'FAILED';

export interface SettlementRow {
  paymentReference: string;
  billerTransactionId: string | null;
  amount: string;
  status: SettlementStatus;
}

export interface PaymentSnapshot {
  paymentReference: string;
  billerCode: string;
  amount: string;
  /** Our status: COMPLETED, FAILED or UNKNOWN, taken from the last payment event. */
  status: string;
  billerTransactionId: string | null;
  lastEventType: string;
  lastEventAt: Date;
}

export type DifferenceType =
  | 'FAILED_HERE_PAID_AT_BILLER'
  | 'UNKNOWN_HERE_PAID_AT_BILLER'
  | 'COMPLETED_HERE_FAILED_AT_BILLER'
  | 'AMOUNT_MISMATCH'
  | 'MISSING_IN_OUR_SYSTEM'
  | 'MISSING_IN_SETTLEMENT'
  | 'DUPLICATE_SETTLEMENT_ROW';

export interface Difference {
  type: DifferenceType;
  paymentReference: string;
  ourStatus: string | null;
  billerStatus: string | null;
  ourAmount: string | null;
  billerAmount: string | null;
  flaggedForSupport: boolean;
}

export interface ReconciliationRunRecord {
  id: string;
  billerCode: string;
  fileName: string | null;
  uploadedBy: string;
  totalRows: number;
  matchedRows: number;
  differenceCount: number;
  createdAt: Date;
  differences: Difference[];
}

export interface ReconciliationRepository {
  upsertSnapshot(snapshot: PaymentSnapshot): Promise<void>;
  findSnapshots(paymentReferences: string[]): Promise<PaymentSnapshot[]>;
  findCompletedSnapshots(
    billerCode: string,
    from: Date,
    to: Date,
  ): Promise<PaymentSnapshot[]>;
  saveRun(
    run: Omit<ReconciliationRunRecord, 'id' | 'createdAt'>,
  ): Promise<ReconciliationRunRecord>;
  findRun(id: string): Promise<ReconciliationRunRecord | null>;
  listRuns(
    limit: number,
  ): Promise<Omit<ReconciliationRunRecord, 'differences'>[]>;
}
