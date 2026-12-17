import Decimal from 'decimal.js';
import type {
  Difference,
  PaymentSnapshot,
  SettlementRow,
} from './reconciliation.types';

export interface ComparisonResult {
  matchedRows: number;
  differences: Difference[];
}

/**
 * Pure comparison of a biller settlement file against our payment snapshots.
 * `expectedCompleted` are our COMPLETED payments in the settlement period; any
 * of them missing from the file is reported.
 */
export function compareSettlement(
  rows: SettlementRow[],
  snapshots: PaymentSnapshot[],
  expectedCompleted: PaymentSnapshot[] = [],
): ComparisonResult {
  const ours = new Map(snapshots.map((s) => [s.paymentReference, s]));
  const seen = new Set<string>();
  const differences: Difference[] = [];
  let matchedRows = 0;

  for (const row of rows) {
    if (seen.has(row.paymentReference)) {
      differences.push({
        type: 'DUPLICATE_SETTLEMENT_ROW',
        paymentReference: row.paymentReference,
        ourStatus: ours.get(row.paymentReference)?.status ?? null,
        billerStatus: row.status,
        ourAmount: ours.get(row.paymentReference)?.amount ?? null,
        billerAmount: row.amount,
        flaggedForSupport: false,
      });
      continue;
    }
    seen.add(row.paymentReference);

    const own = ours.get(row.paymentReference);
    const base = {
      paymentReference: row.paymentReference,
      ourStatus: own?.status ?? null,
      billerStatus: row.status,
      ourAmount: own?.amount ?? null,
      billerAmount: row.amount,
      flaggedForSupport: true,
    };

    if (!own) {
      differences.push({ ...base, type: 'MISSING_IN_OUR_SYSTEM' });
    } else if (row.status === 'PAID' && own.status === 'FAILED') {
      // Hard case #7: biller took the money, we told the customer it failed.
      differences.push({ ...base, type: 'FAILED_HERE_PAID_AT_BILLER' });
    } else if (row.status === 'PAID' && own.status === 'UNKNOWN') {
      differences.push({ ...base, type: 'UNKNOWN_HERE_PAID_AT_BILLER' });
    } else if (row.status === 'FAILED' && own.status === 'COMPLETED') {
      differences.push({ ...base, type: 'COMPLETED_HERE_FAILED_AT_BILLER' });
    } else if (
      row.status === 'PAID' &&
      own.status === 'COMPLETED' &&
      !new Decimal(row.amount).equals(own.amount)
    ) {
      differences.push({ ...base, type: 'AMOUNT_MISMATCH' });
    } else {
      matchedRows++;
    }
  }

  for (const own of expectedCompleted) {
    if (!seen.has(own.paymentReference)) {
      differences.push({
        type: 'MISSING_IN_SETTLEMENT',
        paymentReference: own.paymentReference,
        ourStatus: own.status,
        billerStatus: null,
        ourAmount: own.amount,
        billerAmount: null,
        flaggedForSupport: true,
      });
    }
  }

  return { matchedRows, differences };
}
