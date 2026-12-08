import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AUDIT_REPOSITORY } from './audit.tokens';
import type {
  AuditLogRecord,
  AuditRepository,
  RecordAuditInput,
} from './domain/audit.repository';

const MAX_IDENTIFIER_LENGTH = 64;
const MAX_REASON_LENGTH = 255;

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
    const action = this.requireText(input.action, 'action');
    const entityType = this.requireText(input.entityType, 'entityType');
    const entityId = this.requireText(input.entityId, 'entityId');
    const reason = this.normalizeReason(input.reason);
    const actorUserId =
      input.actorUserId === null || input.actorUserId === undefined
        ? null
        : this.requireText(input.actorUserId, 'actorUserId');

    return this.repository.insert(
      {
        actorUserId,
        action,
        entityType,
        entityId,
        reason,
        before: input.before ?? null,
        after: input.after ?? null,
      },
      manager,
    );
  }

  private requireText(value: string, field: string): string {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (!trimmed) {
      throw new BadRequestException(`${field} is required`);
    }
    if (trimmed.length > MAX_IDENTIFIER_LENGTH) {
      throw new BadRequestException(
        `${field} must be at most ${MAX_IDENTIFIER_LENGTH} characters`,
      );
    }
    return trimmed;
  }

  private normalizeReason(reason?: string | null): string | null {
    if (reason === null || reason === undefined) {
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
}
