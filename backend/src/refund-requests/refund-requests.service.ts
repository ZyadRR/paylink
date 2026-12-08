import { Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../auth';
import { RefundRequestStatus } from './domain/refund-request-status.enum';
import type {
  RefundRequestRecord,
  RefundRequestTransactionRunner,
  RefundRequestsRepository,
} from './domain/refund-requests.repository';
import type {
  CreateRefundRequestDto,
  DecideRefundRequestDto,
} from './dto/refund-request.dto';
import {
  REFUND_REQUEST_TX_RUNNER,
  REFUND_REQUESTS_REPOSITORY,
} from './refund-requests.tokens';

@Injectable()
export class RefundRequestsService {
  constructor(
    @Inject(REFUND_REQUESTS_REPOSITORY)
    private readonly repository: RefundRequestsRepository,
    @Inject(REFUND_REQUEST_TX_RUNNER)
    private readonly transactions: RefundRequestTransactionRunner,
    private readonly audit: AuditService,
  ) {}

  async create(
    input: CreateRefundRequestDto,
    actor: AuthenticatedUser,
  ): Promise<RefundRequestRecord> {
    void this.repository;
    void this.transactions;
    void this.audit;
    return {
      refundRequestId: '0',
      paymentId: input.paymentId,
      userId: actor.userId,
      reason: '',
      status: RefundRequestStatus.REJECTED,
      decidedBy: null,
      decidedAt: null,
      createdAt: new Date(0),
      updatedAt: new Date(0),
    };
  }

  async list(actor: AuthenticatedUser): Promise<RefundRequestRecord[]> {
    void actor;
    return [];
  }

  async getById(
    refundRequestId: string,
    actor: AuthenticatedUser,
  ): Promise<RefundRequestRecord> {
    void actor;
    return {
      refundRequestId,
      paymentId: '0',
      userId: '0',
      reason: '',
      status: RefundRequestStatus.PENDING,
      decidedBy: null,
      decidedAt: null,
      createdAt: new Date(0),
      updatedAt: new Date(0),
    };
  }

  async approve(
    refundRequestId: string,
    input: DecideRefundRequestDto,
    actor: AuthenticatedUser,
  ): Promise<RefundRequestRecord> {
    void input;
    return {
      refundRequestId,
      paymentId: '0',
      userId: '0',
      reason: '',
      status: RefundRequestStatus.PENDING,
      decidedBy: actor.userId,
      decidedAt: null,
      createdAt: new Date(0),
      updatedAt: new Date(0),
    };
  }

  async reject(
    refundRequestId: string,
    input: DecideRefundRequestDto,
    actor: AuthenticatedUser,
  ): Promise<RefundRequestRecord> {
    void input;
    return {
      refundRequestId,
      paymentId: '0',
      userId: '0',
      reason: '',
      status: RefundRequestStatus.PENDING,
      decidedBy: actor.userId,
      decidedAt: null,
      createdAt: new Date(0),
      updatedAt: new Date(0),
    };
  }
}
