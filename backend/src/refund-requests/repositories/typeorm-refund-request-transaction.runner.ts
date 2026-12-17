import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { RefundRequestTransactionRunner } from '../domain/refund-requests.repository';

@Injectable()
export class TypeOrmRefundRequestTransactionRunner
  implements RefundRequestTransactionRunner
{
  constructor(private readonly dataSource: DataSource) {}

  run<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    return this.dataSource.transaction(work);
  }
}
