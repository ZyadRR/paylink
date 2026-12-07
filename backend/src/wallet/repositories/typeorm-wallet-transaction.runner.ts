import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type {
  WalletTransaction,
  WalletTransactionRunner,
} from '../domain/wallet-transaction';

@Injectable()
export class TypeOrmWalletTransactionRunner
  implements WalletTransactionRunner
{
  constructor(private readonly dataSource: DataSource) {}

  run<T>(_work: (tx: WalletTransaction) => Promise<T>): Promise<T> {
    void this.dataSource;
    void _work;

    return Promise.reject(
      new Error('Wallet transaction runner is not implemented yet'),
    );
  }
}
