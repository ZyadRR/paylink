import { DataSource } from 'typeorm';
import { User } from '../../src/accounts/entities/user.entity';
import { AuditLog } from '../../src/audit/entities/audit-log.entity';
import { Commission } from '../../src/commission/entities/commission.entity';
import { FeeRule } from '../../src/fee/entities/fee-rule.entity';
import { FeeRuleTier } from '../../src/fee/entities/fee-rule-tier.entity';
import { Promotion } from '../../src/fee/entities/promotion.entity';
import { LimitRule } from '../../src/limit/entities/limit-rule.entity';
import { RefundRequest } from '../../src/refund-requests/entities/refund-request.entity';
import { CreateWalletLedger1796515200000 } from '../../src/database/migrations/1796515200000-CreateWalletLedger';
import { CreateWalletHolds1796601600000 } from '../../src/database/migrations/1796601600000-CreateWalletHolds';
import { CreateTopUps1796688000000 } from '../../src/database/migrations/1796688000000-CreateTopUps';
import { HardenTopUps1796774400000 } from '../../src/database/migrations/1796774400000-HardenTopUps';
import { CreateFeeRulesAndCommissions1796889600000 } from '../../src/database/migrations/1796889600000-CreateFeeRulesAndCommissions';
import { CreateLimitsAndAudit1796976000000 } from '../../src/database/migrations/1796976000000-CreateLimitsAndAudit';
import { CreateRefundRequests1797062400000 } from '../../src/database/migrations/1797062400000-CreateRefundRequests';
import { CreatePayments1797158400000 } from '../../src/database/migrations/1797158400000-CreatePayments';
import { CreateNotificationsAndReconciliation1797244800000 } from '../../src/database/migrations/1797244800000-CreateNotificationsAndReconciliation';
import { Notification } from '../../src/notifications/entities/notification.entity';
import { Payment } from '../../src/payments/entities/payment.entity';
import {
  ReconciliationDifference,
  ReconciliationPaymentSnapshot,
  ReconciliationRun,
} from '../../src/reconciliation/entities/reconciliation.entity';
import { Hold } from '../../src/wallet/entities/hold.entity';
import { LedgerEntry } from '../../src/wallet/entities/ledger-entry.entity';
import { TopUp } from '../../src/wallet/entities/top-up.entity';
import { Wallet } from '../../src/wallet/entities/wallet.entity';

export const integrationDatabaseUrl =
  process.env.DATABASE_URL ??
  'postgresql://paylink:paylink@localhost:5432/paylink';

export function createIntegrationDataSource(): DataSource {
  return new DataSource({
    type: 'postgres',
    url: integrationDatabaseUrl,
    entities: [
      User,
      Wallet,
      LedgerEntry,
      Hold,
      TopUp,
      FeeRule,
      FeeRuleTier,
      Promotion,
      Commission,
      LimitRule,
      AuditLog,
      RefundRequest,
      Payment,
      Notification,
      ReconciliationPaymentSnapshot,
      ReconciliationRun,
      ReconciliationDifference,
    ],
    migrations: [
      CreateWalletLedger1796515200000,
      CreateWalletHolds1796601600000,
      CreateTopUps1796688000000,
      HardenTopUps1796774400000,
      CreateFeeRulesAndCommissions1796889600000,
      CreateLimitsAndAudit1796976000000,
      CreateRefundRequests1797062400000,
      CreatePayments1797158400000,
      CreateNotificationsAndReconciliation1797244800000,
    ],
    synchronize: false,
  });
}
