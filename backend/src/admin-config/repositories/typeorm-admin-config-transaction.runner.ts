import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { AdminConfigTransactionRunner } from '../domain/admin-config.repository';

@Injectable()
export class TypeOrmAdminConfigTransactionRunner
  implements AdminConfigTransactionRunner
{
  constructor(private readonly dataSource: DataSource) {}

  run<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    return this.dataSource.transaction(work);
  }
}
