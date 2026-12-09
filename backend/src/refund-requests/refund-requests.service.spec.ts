import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import type {
  AuditLogRecord,
  AuditRepository,
  RecordAuditInput,
} from '../audit/domain/audit.repository';
import { UserRole, type AuthenticatedUser } from '../auth';
import { RefundRequestStatus } from './domain/refund-request-status.enum';
import type {
  CreateRefundRequestFields,
  RefundRequestRecord,
  RefundRequestTransactionRunner,
  RefundRequestsRepository,
} from './domain/refund-requests.repository';
import { RefundRequestsService } from './refund-requests.service';

class InMemoryRefundRequestsRepository implements RefundRequestsRepository {
  records = new Map<string, RefundRequestRecord>();
  failCreateWith: unknown = null;
  private seq = 0;

  async create(
    fields: CreateRefundRequestFields,
  ): Promise<RefundRequestRecord> {
    if (this.failCreateWith !== null) {
      throw this.failCreateWith;
    }
    this.seq += 1;
    const now = new Date('2026-12-08T12:00:00Z');
    const record: RefundRequestRecord = {
      refundRequestId: String(this.seq),
      paymentId: fields.paymentId,
      userId: fields.userId,
      reason: fields.reason,
      status: RefundRequestStatus.PENDING,
      decidedBy: null,
      decidedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.records.set(record.refundRequestId, record);
    return { ...record };
  }

  async findById(refundRequestId: string) {
    const row = this.records.get(refundRequestId);
    return row ? { ...row } : null;
  }

  async lockById(refundRequestId: string) {
    return this.findById(refundRequestId);
  }

  async findActiveByPaymentId(paymentId: string) {
    const active = Array.from(this.records.values()).find(
      (r) =>
        r.paymentId === paymentId &&
        (r.status === RefundRequestStatus.PENDING ||
          r.status === RefundRequestStatus.APPROVED),
    );
    return active ? { ...active } : null;
  }

  async listAll() {
    return Array.from(this.records.values()).map((r) => ({ ...r }));
  }

  async listByUserId(userId: string) {
    return Array.from(this.records.values())
      .filter((r) => r.userId === userId)
      .map((r) => ({ ...r }));
  }

  async saveDecision(
    refundRequestId: string,
    status: RefundRequestStatus.APPROVED | RefundRequestStatus.REJECTED,
    decidedBy: string,
    decidedAt: Date,
  ): Promise<RefundRequestRecord> {
    const existing = this.records.get(refundRequestId);
    if (!existing) {
      throw new NotFoundException('Refund request not found');
    }
    const updated: RefundRequestRecord = {
      ...existing,
      status,
      decidedBy,
      decidedAt,
      updatedAt: decidedAt,
    };
    this.records.set(refundRequestId, updated);
    return { ...updated };
  }
}

class InMemoryAuditRepository implements AuditRepository {
  records: AuditLogRecord[] = [];
  failNext = false;

  async insert(input: RecordAuditInput): Promise<AuditLogRecord> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('audit insert failed');
    }
    const record: AuditLogRecord = {
      id: String(this.records.length + 1),
      actorUserId: input.actorUserId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      reason: input.reason ?? null,
      before: input.before ?? null,
      after: input.after ?? null,
      createdAt: new Date('2026-12-08T12:00:00Z'),
    };
    this.records.push(record);
    return record;
  }
}

class RollbackableTxRunner implements RefundRequestTransactionRunner {
  constructor(private readonly repo: InMemoryRefundRequestsRepository) {}

  async run<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    const backup = structuredClone(this.repo.records);
    try {
      return await work({} as EntityManager);
    } catch (error) {
      this.repo.records = backup;
      throw error;
    }
  }
}

describe('RefundRequestsService', () => {
  let repo: InMemoryRefundRequestsRepository;
  let auditRepo: InMemoryAuditRepository;
  let service: RefundRequestsService;

  const alice: AuthenticatedUser = { userId: '1', role: UserRole.CUSTOMER };
  const bob: AuthenticatedUser = { userId: '2', role: UserRole.CUSTOMER };
  const support: AuthenticatedUser = { userId: '10', role: UserRole.SUPPORT };

  beforeEach(() => {
    repo = new InMemoryRefundRequestsRepository();
    auditRepo = new InMemoryAuditRepository();
    service = new RefundRequestsService(
      repo,
      new RollbackableTxRunner(repo),
      new AuditService(auditRepo),
    );
  });

  it('creates a PENDING refund request and writes an audit row', async () => {
    const created = await service.create(
      { paymentId: '500', reason: '  Double billed  ' },
      alice,
    );

    expect(created).toMatchObject({
      refundRequestId: '1',
      paymentId: '500',
      userId: '1',
      reason: 'Double billed',
      status: RefundRequestStatus.PENDING,
      decidedBy: null,
      decidedAt: null,
    });
    expect(auditRepo.records[0]).toMatchObject({
      actorUserId: '1',
      action: 'REFUND_REQUEST_CREATED',
      entityType: 'refund_request',
      entityId: '1',
      reason: 'Double billed',
    });
  });

  it('rejects duplicate PENDING or APPROVED request for same payment, but allows new request after REJECTED', async () => {
    const first = await service.create(
      { paymentId: '501', reason: 'Wrong meter' },
      alice,
    );

    await expect(
      service.create({ paymentId: '501', reason: 'Retry' }, alice),
    ).rejects.toThrow(ConflictException);

    await service.reject(
      first.refundRequestId,
      { reason: 'Biller confirmed delivery' },
      support,
    );

    const second = await service.create(
      { paymentId: '501', reason: 'New evidence' },
      alice,
    );
    expect(second.status).toBe(RefundRequestStatus.PENDING);

    await service.approve(
      second.refundRequestId,
      { reason: 'Confirmed' },
      support,
    );

    await expect(
      service.create({ paymentId: '501', reason: 'Duplicate after approval' }, alice),
    ).rejects.toThrow(ConflictException);
  });

  it('isolates customer reads (list returns own, getById hides another customer request as 404)', async () => {
    const aliceReq = await service.create(
      { paymentId: '601', reason: 'Alice issue' },
      alice,
    );
    await service.create({ paymentId: '602', reason: 'Bob issue' }, bob);

    await expect(service.list(alice)).resolves.toHaveLength(1);
    await expect(service.list(support)).resolves.toHaveLength(2);
    await expect(
      service.getById(aliceReq.refundRequestId, bob),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.getById(aliceReq.refundRequestId, support),
    ).resolves.toMatchObject({ refundRequestId: aliceReq.refundRequestId });
  });

  it('approves or rejects only PENDING requests and rolls back if audit fails', async () => {
    const req = await service.create(
      { paymentId: '701', reason: 'Failed topup' },
      alice,
    );

    auditRepo.failNext = true;
    await expect(
      service.approve(req.refundRequestId, { reason: 'Approve' }, support),
    ).rejects.toThrow('audit insert failed');
    expect(repo.records.get(req.refundRequestId)?.status).toBe(
      RefundRequestStatus.PENDING,
    );

    const approved = await service.approve(
      req.refundRequestId,
      { reason: 'Verified' },
      support,
    );
    expect(approved.status).toBe(RefundRequestStatus.APPROVED);
    expect(approved.decidedBy).toBe('10');

    await expect(
      service.reject(req.refundRequestId, {}, support),
    ).rejects.toThrow(ConflictException);

    await expect(
      service.create({ paymentId: 'abc', reason: 'bad id' }, alice),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects invalid payment ids and reasons before writing anything', async () => {
    await expect(
      service.create({ paymentId: '0', reason: 'Zero id' }, alice),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.create({ paymentId: 5 as never, reason: 'Wrong type' }, alice),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.create({ paymentId: '801', reason: '   ' }, alice),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.create({ paymentId: '802', reason: 'x'.repeat(256) }, alice),
    ).rejects.toThrow(BadRequestException);
    await expect(service.getById('0', alice)).rejects.toThrow(
      BadRequestException,
    );
    expect(repo.records.size).toBe(0);
    expect(auditRepo.records).toHaveLength(0);
  });

  it('maps a database unique violation to Conflict and rethrows other create errors', async () => {
    repo.failCreateWith = { code: '23505' };
    await expect(
      service.create({ paymentId: '803', reason: 'Duplicate' }, alice),
    ).rejects.toThrow(ConflictException);

    repo.failCreateWith = { driverError: { code: '23505' } };
    await expect(
      service.create({ paymentId: '804', reason: 'Duplicate' }, alice),
    ).rejects.toThrow(ConflictException);

    const failure = new Error('insert blew up');
    repo.failCreateWith = failure;
    await expect(
      service.create({ paymentId: '805', reason: 'Boom' }, alice),
    ).rejects.toBe(failure);

    repo.failCreateWith = 'not an object';
    await expect(
      service.create({ paymentId: '806', reason: 'Boom' }, alice),
    ).rejects.toBe('not an object');
    expect(auditRepo.records).toHaveLength(0);
  });

  it('decides only existing PENDING requests and normalizes decision reasons', async () => {
    await expect(
      service.approve('999', {}, support),
    ).rejects.toThrow(NotFoundException);

    const req = await service.create(
      { paymentId: '901', reason: 'Decision checks' },
      alice,
    );

    await expect(
      service.approve(req.refundRequestId, { reason: 5 as never }, support),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.approve(
        req.refundRequestId,
        { reason: 'x'.repeat(256) },
        support,
      ),
    ).rejects.toThrow(BadRequestException);

    const approved = await service.approve(
      req.refundRequestId,
      { reason: '   ' },
      support,
    );
    expect(approved.status).toBe(RefundRequestStatus.APPROVED);
    expect(
      auditRepo.records.find((r) => r.action === 'REFUND_REQUEST_APPROVED')
        ?.reason,
    ).toBeNull();
  });
});
