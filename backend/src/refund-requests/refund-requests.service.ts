import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { UserRole, type AuthenticatedUser } from '../auth';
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

const MAX_REASON_LENGTH = 255;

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
    const paymentId = this.assertPositiveId(input.paymentId, 'paymentId');
    const reason = this.requireReason(input.reason);

    return this.transactions.run(async (manager) => {
      const existing = await this.repository.findActiveByPaymentId(
        paymentId,
        manager,
      );
      if (existing) {
        throw new ConflictException(
          'An active or approved refund request already exists for this payment',
        );
      }

      let created: RefundRequestRecord;
      try {
        created = await this.repository.create(
          {
            paymentId,
            userId: actor.userId,
            reason,
          },
          manager,
        );
      } catch (error) {
        if (this.isUniqueViolation(error)) {
          throw new ConflictException(
            'An active or approved refund request already exists for this payment',
          );
        }
        throw error;
      }

      await this.audit.record(
        {
          actorUserId: actor.userId,
          action: 'REFUND_REQUEST_CREATED',
          entityType: 'refund_request',
          entityId: created.refundRequestId,
          reason,
          before: null,
          after: this.auditSnapshot(created),
        },
        manager,
      );

      return created;
    });
  }

  list(actor: AuthenticatedUser): Promise<RefundRequestRecord[]> {
    if (actor.role === UserRole.SUPPORT || actor.role === UserRole.ADMIN) {
      return this.repository.listAll();
    }
    return this.repository.listByUserId(actor.userId);
  }

  async getById(
    refundRequestId: string,
    actor: AuthenticatedUser,
  ): Promise<RefundRequestRecord> {
    const id = this.assertPositiveId(refundRequestId, 'refundRequestId');
    const row = await this.repository.findById(id);
    if (
      !row ||
      (actor.role === UserRole.CUSTOMER && row.userId !== actor.userId)
    ) {
      throw new NotFoundException('Refund request not found');
    }
    return row;
  }

  approve(
    refundRequestId: string,
    input: DecideRefundRequestDto,
    actor: AuthenticatedUser,
  ): Promise<RefundRequestRecord> {
    return this.decide(
      refundRequestId,
      RefundRequestStatus.APPROVED,
      'REFUND_REQUEST_APPROVED',
      input,
      actor,
    );
  }

  reject(
    refundRequestId: string,
    input: DecideRefundRequestDto,
    actor: AuthenticatedUser,
  ): Promise<RefundRequestRecord> {
    return this.decide(
      refundRequestId,
      RefundRequestStatus.REJECTED,
      'REFUND_REQUEST_REJECTED',
      input,
      actor,
    );
  }

  private async decide(
    refundRequestId: string,
    targetStatus: RefundRequestStatus.APPROVED | RefundRequestStatus.REJECTED,
    action: 'REFUND_REQUEST_APPROVED' | 'REFUND_REQUEST_REJECTED',
    input: DecideRefundRequestDto,
    actor: AuthenticatedUser,
  ): Promise<RefundRequestRecord> {
    const id = this.assertPositiveId(refundRequestId, 'refundRequestId');
    const decisionReason = this.normalizeOptionalReason(input?.reason);

    return this.transactions.run(async (manager) => {
      const existing = await this.repository.lockById(id, manager);
      if (!existing) {
        throw new NotFoundException('Refund request not found');
      }
      if (existing.status !== RefundRequestStatus.PENDING) {
        throw new ConflictException(
          `Refund request is already ${existing.status}`,
        );
      }

      const decidedAt = new Date();
      const updated = await this.repository.saveDecision(
        id,
        targetStatus,
        actor.userId,
        decidedAt,
        manager,
      );

      await this.audit.record(
        {
          actorUserId: actor.userId,
          action,
          entityType: 'refund_request',
          entityId: id,
          reason: decisionReason,
          before: this.auditSnapshot(existing),
          after: this.auditSnapshot(updated),
        },
        manager,
      );

      return updated;
    });
  }

  private assertPositiveId(value: string, field: string): string {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (!/^[1-9]\d*$/.test(trimmed)) {
      throw new BadRequestException(`${field} must be a positive integer`);
    }
    return trimmed;
  }

  private requireReason(reason: string): string {
    const trimmed = typeof reason === 'string' ? reason.trim() : '';
    if (!trimmed) {
      throw new BadRequestException('reason is required');
    }
    if (trimmed.length > MAX_REASON_LENGTH) {
      throw new BadRequestException(
        `reason must be at most ${MAX_REASON_LENGTH} characters`,
      );
    }
    return trimmed;
  }

  private normalizeOptionalReason(reason?: string): string | null {
    if (reason === undefined) {
      return null;
    }
    if (typeof reason !== 'string') {
      throw new BadRequestException('reason must be a string');
    }
    const trimmed = reason.trim();
    if (!trimmed) {
      return null;
    }
    if (trimmed.length > MAX_REASON_LENGTH) {
      throw new BadRequestException(
        `reason must be at most ${MAX_REASON_LENGTH} characters`,
      );
    }
    return trimmed;
  }

  private isUniqueViolation(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) {
      return false;
    }
    const queryError = error as {
      code?: string;
      driverError?: { code?: string };
    };
    return (
      queryError.driverError?.code === '23505' || queryError.code === '23505'
    );
  }

  private auditSnapshot(record: RefundRequestRecord): Record<string, unknown> {
    return {
      refundRequestId: record.refundRequestId,
      paymentId: record.paymentId,
      userId: record.userId,
      reason: record.reason,
      status: record.status,
      decidedBy: record.decidedBy,
      decidedAt: record.decidedAt ? record.decidedAt.toISOString() : null,
    };
  }
}
