import type { EntityManager } from 'typeorm';
import type { RefundRequestStatus } from './refund-request-status.enum';

export interface RefundRequestRecord {
  refundRequestId: string;
  paymentId: string;
  userId: string;
  reason: string;
  status: RefundRequestStatus;
  decidedBy: string | null;
  decidedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateRefundRequestFields {
  paymentId: string;
  userId: string;
  reason: string;
}

export interface RefundRequestTransactionRunner {
  run<T>(work: (manager: EntityManager) => Promise<T>): Promise<T>;
}

export interface RefundRequestsRepository {
  create(
    fields: CreateRefundRequestFields,
    manager: EntityManager,
  ): Promise<RefundRequestRecord>;
  findById(
    refundRequestId: string,
    manager?: EntityManager,
  ): Promise<RefundRequestRecord | null>;
  lockById(
    refundRequestId: string,
    manager: EntityManager,
  ): Promise<RefundRequestRecord | null>;
  findActiveByPaymentId(
    paymentId: string,
    manager: EntityManager,
  ): Promise<RefundRequestRecord | null>;
  listAll(manager?: EntityManager): Promise<RefundRequestRecord[]>;
  listByUserId(
    userId: string,
    manager?: EntityManager,
  ): Promise<RefundRequestRecord[]>;
  saveDecision(
    refundRequestId: string,
    status: RefundRequestStatus.APPROVED | RefundRequestStatus.REJECTED,
    decidedBy: string,
    decidedAt: Date,
    manager: EntityManager,
  ): Promise<RefundRequestRecord>;
}
