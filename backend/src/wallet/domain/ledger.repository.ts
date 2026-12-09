import type { LedgerEntry } from '../entities/ledger-entry.entity';
import { BalanceBucket } from './balance-bucket.enum';
import { LedgerEntryType } from './ledger-entry-type.enum';

export interface NewLedgerEntry {
  walletId: string;
  entryType: LedgerEntryType;
  balanceBucket: BalanceBucket;
  amount: string;
  paymentId?: string | null;
  topupId?: string | null;
  refundRequestId?: string | null;
  commissionId?: string | null;
  holdId?: string | null;
}

export interface LedgerBalances {
  available: string;
  held: string;
}

export interface LedgerRepository {
  append(entries: NewLedgerEntry[]): Promise<LedgerEntry[]>;
  balances(walletId: string): Promise<LedgerBalances>;
  sum(walletId: string, bucket: BalanceBucket): Promise<string>;
  list(walletId: string): Promise<LedgerEntry[]>;
}
