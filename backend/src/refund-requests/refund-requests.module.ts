import { Module } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { RefundRequestStatus } from './domain/refund-request-status.enum';
import type {
  RefundRequestRecord,
  RefundRequestTransactionRunner,
  RefundRequestsRepository,
} from './domain/refund-requests.repository';
import { RefundRequestsService } from './refund-requests.service';
import {
  REFUND_REQUEST_TX_RUNNER,
  REFUND_REQUESTS_REPOSITORY,
} from './refund-requests.tokens';

const stubRecord: RefundRequestRecord = {
  refundRequestId: '0',
  paymentId: '0',
  userId: '0',
  reason: '',
  status: RefundRequestStatus.PENDING,
  decidedBy: null,
  decidedAt: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

const stubTxRunner: RefundRequestTransactionRunner = {
  run<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    return work({} as EntityManager);
  },
};

const stubRepository: RefundRequestsRepository = {
  async create() {
    return stubRecord;
  },
  async findById() {
    return null;
  },
  async lockById() {
    return null;
  },
  async findActiveByPaymentId() {
    return null;
  },
  async listAll() {
    return [];
  },
  async listByUserId() {
    return [];
  },
  async saveDecision() {
    return stubRecord;
  },
};

@Module({
  imports: [AuditModule, AuthModule],
  providers: [
    RefundRequestsService,
    { provide: REFUND_REQUESTS_REPOSITORY, useValue: stubRepository },
    { provide: REFUND_REQUEST_TX_RUNNER, useValue: stubTxRunner },
  ],
  exports: [RefundRequestsService],
})
export class RefundRequestsModule {}
