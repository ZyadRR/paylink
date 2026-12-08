import { DataSource } from 'typeorm';
import { User } from '../../src/accounts/entities/user.entity';
import { CreateWalletLedger1796515200000 } from '../../src/database/migrations/1796515200000-CreateWalletLedger';
import { CreateWalletHolds1796601600000 } from '../../src/database/migrations/1796601600000-CreateWalletHolds';
import { CreateTopUps1796688000000 } from '../../src/database/migrations/1796688000000-CreateTopUps';
import { HardenTopUps1796774400000 } from '../../src/database/migrations/1796774400000-HardenTopUps';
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
    entities: [User, Wallet, LedgerEntry, Hold, TopUp],
    migrations: [
      CreateWalletLedger1796515200000,
      CreateWalletHolds1796601600000,
      CreateTopUps1796688000000,
      HardenTopUps1796774400000,
    ],
    synchronize: false,
  });
}
