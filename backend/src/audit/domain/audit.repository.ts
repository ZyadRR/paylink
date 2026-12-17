import type { EntityManager } from 'typeorm';

export interface AuditLogRecord {
  id: string;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  reason: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  createdAt: Date;
}

export interface RecordAuditInput {
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  reason?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}

export interface AuditRepository {
  insert(
    input: RecordAuditInput,
    manager?: EntityManager,
  ): Promise<AuditLogRecord>;
}
