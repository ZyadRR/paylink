import { Inject, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AUDIT_REPOSITORY } from './audit.tokens';
import type {
  AuditLogRecord,
  AuditRepository,
  RecordAuditInput,
} from './domain/audit.repository';

@Injectable()
export class AuditService {
  constructor(
    @Inject(AUDIT_REPOSITORY)
    private readonly repository: AuditRepository,
  ) {}

  async record(
    input: RecordAuditInput,
    manager?: EntityManager,
  ): Promise<AuditLogRecord> {
    void input;
    void manager;
    return {
      id: '0',
      actorUserId: null,
      action: '',
      entityType: '',
      entityId: '',
      reason: null,
      before: null,
      after: null,
      createdAt: new Date(0),
    };
  }
}
