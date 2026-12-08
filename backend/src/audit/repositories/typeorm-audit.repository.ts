import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import type {
  AuditLogRecord,
  AuditRepository,
  RecordAuditInput,
} from '../domain/audit.repository';
import { AuditLog } from '../entities/audit-log.entity';

@Injectable()
export class TypeOrmAuditRepository implements AuditRepository {
  constructor(
    @InjectRepository(AuditLog)
    private readonly auditLogs: Repository<AuditLog>,
  ) {}

  async insert(
    input: RecordAuditInput,
    manager?: EntityManager,
  ): Promise<AuditLogRecord> {
    const repo = manager ? manager.getRepository(AuditLog) : this.auditLogs;
    const entity = repo.create({
      actorUserId: input.actorUserId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      reason: input.reason ?? null,
      before: input.before ?? null,
      after: input.after ?? null,
    });
    const saved = await repo.save(entity);
    return {
      id: saved.id,
      actorUserId: saved.actorUserId,
      action: saved.action,
      entityType: saved.entityType,
      entityId: saved.entityId,
      reason: saved.reason,
      before: saved.before,
      after: saved.after,
      createdAt: saved.createdAt,
    };
  }
}
