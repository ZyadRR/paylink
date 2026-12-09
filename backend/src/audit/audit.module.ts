import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditService } from './audit.service';
import { AUDIT_REPOSITORY } from './audit.tokens';
import { AuditLog } from './entities/audit-log.entity';
import { TypeOrmAuditRepository } from './repositories/typeorm-audit.repository';

@Module({
  imports: [TypeOrmModule.forFeature([AuditLog])],
  providers: [
    AuditService,
    { provide: AUDIT_REPOSITORY, useClass: TypeOrmAuditRepository },
  ],
  exports: [AuditService],
})
export class AuditModule {}
