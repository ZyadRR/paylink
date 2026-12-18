
import 'dotenv/config';
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { User } from '../accounts/entities/user.entity';
import { AuditLog } from '../audit/entities/audit-log.entity';
import { Commission } from '../commission/entities/commission.entity';
import { FeeRule } from '../fee/entities/fee-rule.entity';
import { FeeRuleTier } from '../fee/entities/fee-rule-tier.entity';
import { Promotion } from '../fee/entities/promotion.entity';
import { LimitRule } from '../limit/entities/limit-rule.entity';
import { RefundRequest } from '../refund-requests/entities/refund-request.entity';
import { CreatePayments1797158400000 } from './migrations/1797158400000-CreatePayments';
import { CreateNotificationsAndReconciliation1797244800000 } from './migrations/1797244800000-CreateNotificationsAndReconciliation';
import { Notification } from '../notifications/entities/notification.entity';
import {
  ReconciliationDifference,
  ReconciliationPaymentSnapshot,
  ReconciliationRun,
} from '../reconciliation/entities/reconciliation.entity';
import { Payment } from '../payments/entities/payment.entity';
import { Biller } from '../billers/entities/biller.entity';
import { BillerServiceEntity } from '../billers/entities/biller-service.entity';
import { RequiredField } from '../billers/entities/required-field.entity';
import { TopUpNetCallbackEvent } from '../billers/entities/topupnet-callback.entity';
import { CreateBillersAndReconciliation1797240000000 } from './migrations/1797240000000-CreateBillersAndReconciliation';
import { Hold } from '../wallet/entities/hold.entity';
import { LedgerEntry } from '../wallet/entities/ledger-entry.entity';
import { TopUp } from '../wallet/entities/top-up.entity';
import { Wallet } from '../wallet/entities/wallet.entity';
import { CreateWalletLedger1796515200000 } from './migrations/1796515200000-CreateWalletLedger';
import { CreateWalletHolds1796601600000 } from './migrations/1796601600000-CreateWalletHolds';
import { CreateTopUps1796688000000 } from './migrations/1796688000000-CreateTopUps';
import { HardenTopUps1796774400000 } from './migrations/1796774400000-HardenTopUps';
import { CreateFeeRulesAndCommissions1796889600000 } from './migrations/1796889600000-CreateFeeRulesAndCommissions';
import { CreateLimitsAndAudit1796976000000 } from './migrations/1796976000000-CreateLimitsAndAudit';
import { CreateRefundRequests1797062400000 } from './migrations/1797062400000-CreateRefundRequests';

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error('DATABASE_URL is required to run TypeORM migrations');
}

export default new DataSource({
  type: 'postgres',
  url: databaseUrl,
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
    Biller,
    BillerServiceEntity,
    RequiredField,
    TopUpNetCallbackEvent,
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
    CreateBillersAndReconciliation1797240000000,
    CreateNotificationsAndReconciliation1797244800000,
  ],
  synchronize: false,
});
