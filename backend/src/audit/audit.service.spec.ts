import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AuditService } from './audit.service';
import type {
  AuditLogRecord,
  AuditRepository,
  RecordAuditInput,
} from './domain/audit.repository';

class InMemoryAuditRepository implements AuditRepository {
  readonly records: AuditLogRecord[] = [];
  lastManager: EntityManager | undefined;

  async insert(
    input: RecordAuditInput,
    manager?: EntityManager,
  ): Promise<AuditLogRecord> {
    this.lastManager = manager;
    const record: AuditLogRecord = {
      id: String(this.records.length + 1),
      actorUserId: input.actorUserId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      reason: input.reason ?? null,
      before: input.before ?? null,
      after: input.after ?? null,
      createdAt: new Date('2026-12-08T10:00:00Z'),
    };
    this.records.push(record);
    return record;
  }
}

describe('AuditService', () => {
  let repo: InMemoryAuditRepository;
  let service: AuditService;

  beforeEach(() => {
    repo = new InMemoryAuditRepository();
    service = new AuditService(repo);
  });

  it('records an audit entry inside the supplied transaction manager', async () => {
    const fakeManager = { id: 'tx-1' } as unknown as EntityManager;

    const saved = await service.record(
      {
        actorUserId: '7',
        action: 'FEE_RULE_UPDATED',
        entityType: 'fee_rule',
        entityId: '1',
        reason: '  Tariff update  ',
        before: { fixedAmount: '2.50' },
        after: { fixedAmount: '3.00' },
      },
      fakeManager,
    );

    expect(repo.lastManager).toBe(fakeManager);
    expect(saved).toMatchObject({
      id: '1',
      actorUserId: '7',
      action: 'FEE_RULE_UPDATED',
      entityType: 'fee_rule',
      entityId: '1',
      reason: 'Tariff update',
      before: { fixedAmount: '2.50' },
      after: { fixedAmount: '3.00' },
    });
  });

  it('allows null actorUserId for system actions and normalizes blank reason to null', async () => {
    const saved = await service.record({
      actorUserId: null,
      action: 'SYSTEM_SYNC',
      entityType: 'limit_rule',
      entityId: 'BASIC',
      reason: '   ',
    });

    expect(saved.actorUserId).toBeNull();
    expect(saved.action).toBe('SYSTEM_SYNC');
    expect(saved.reason).toBeNull();
    expect(saved.before).toBeNull();
    expect(saved.after).toBeNull();
  });

  it('rejects missing action, entityType, entityId or oversized reason', async () => {
    await expect(
      service.record({
        actorUserId: '1',
        action: '   ',
        entityType: 'fee_rule',
        entityId: '1',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.record({
        actorUserId: '1',
        action: 'FEE_RULE_UPDATED',
        entityType: '',
        entityId: '1',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.record({
        actorUserId: '1',
        action: 'FEE_RULE_UPDATED',
        entityType: 'fee_rule',
        entityId: '  ',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.record({
        actorUserId: '1',
        action: 'FEE_RULE_UPDATED',
        entityType: 'fee_rule',
        entityId: '1',
        reason: 'x'.repeat(256),
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects identifiers longer than 64 characters and non-string reasons', async () => {
    await expect(
      service.record({
        actorUserId: '1',
        action: 'x'.repeat(65),
        entityType: 'fee_rule',
        entityId: '1',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.record({
        actorUserId: '1',
        action: 'FEE_RULE_UPDATED',
        entityType: 'fee_rule',
        entityId: '1',
        reason: 5 as never,
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.record({
        actorUserId: '',
        action: 'FEE_RULE_UPDATED',
        entityType: 'fee_rule',
        entityId: '1',
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
