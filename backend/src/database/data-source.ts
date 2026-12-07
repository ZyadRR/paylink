import 'dotenv/config';
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { User } from '../accounts/entities/user.entity';
import { Hold } from '../wallet/entities/hold.entity';
import { LedgerEntry } from '../wallet/entities/ledger-entry.entity';
import { Wallet } from '../wallet/entities/wallet.entity';
import { CreateWalletLedger1796515200000 } from './migrations/1796515200000-CreateWalletLedger';
import { CreateWalletHolds1796601600000 } from './migrations/1796601600000-CreateWalletHolds';

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error('DATABASE_URL is required to run TypeORM migrations');
}

export default new DataSource({
  type: 'postgres',
  url: databaseUrl,
  entities: [User, Wallet, LedgerEntry, Hold],
  migrations: [
    CreateWalletLedger1796515200000,
    CreateWalletHolds1796601600000,
  ],
  synchronize: false,
});
