import type { AuditLogRecord, RecordAuditInput } from '../../audit/domain/audit.repository';
import type { Hold } from '../entities/hold.entity';
import type { LedgerEntry } from '../entities/ledger-entry.entity';
import type { Wallet } from '../entities/wallet.entity';
import { HoldStatus } from './hold-status.enum';
import type { LedgerBalances, NewLedgerEntry } from './ledger.repository';

export interface WalletAuditContext {
  actorUserId: string | null;
  reason?: string | null;
}

export interface NewHold {
  walletId: string;
  paymentId?: string | null;
  amount: string;
  status?: HoldStatus;
}

export interface WalletTransaction {
  lockWallet(walletId: string): Promise<Wallet | null>;
  balances(walletId: string): Promise<LedgerBalances>;
  createHold(data: NewHold): Promise<Hold>;
  findHold(holdId: string): Promise<Hold | null>;
  lockHold(holdId: string): Promise<Hold | null>;
  updateHoldStatus(hold: Hold, status: HoldStatus): Promise<Hold>;
  appendLedger(entries: NewLedgerEntry[]): Promise<LedgerEntry[]>;
  recordAudit?(input: RecordAuditInput): Promise<AuditLogRecord>;
}

export interface WalletTransactionRunner {
  run<T>(work: (tx: WalletTransaction) => Promise<T>): Promise<T>;
}
