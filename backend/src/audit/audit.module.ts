import { Module } from '@nestjs/common';
import { AuditService } from './audit.service';
import { AUDIT_REPOSITORY } from './audit.tokens';
import type { AuditRepository } from './domain/audit.repository';

const stubAuditRepository: AuditRepository = {
  async insert() {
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
  },
};

@Module({
  providers: [
    AuditService,
    { provide: AUDIT_REPOSITORY, useValue: stubAuditRepository },
  ],
  exports: [AuditService],
})
export class AuditModule {}
