import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import type { PaymentEventMessage } from '../events/payment-event.message';
import { compareSettlement } from './domain/compare-settlement';
import type {
  ReconciliationRepository,
  ReconciliationRunRecord,
} from './domain/reconciliation.types';
import { parseSettlementFile } from './domain/settlement-file.parser';
import { RECONCILIATION_REPOSITORY } from './reconciliation.tokens';

const OUR_STATUS_BY_EVENT: Record<PaymentEventMessage['type'], string> = {
  PaymentCompleted: 'COMPLETED',
  PaymentFailed: 'FAILED',
  PaymentUnknown: 'UNKNOWN',
};

export interface ReconcileInput {
  billerCode: string;
  csv: string;
  fileName?: string;
  /** Together these enable the "completed here, missing in the file" check. */
  from?: string;
  to?: string;
}

@Injectable()
export class ReconciliationService {
  constructor(
    @Inject(RECONCILIATION_REPOSITORY)
    private readonly repository: ReconciliationRepository,
    private readonly audit: AuditService,
  ) {}

  /** Event side: keep our own copy of each payment's latest state. */
  async recordPaymentEvent(event: PaymentEventMessage): Promise<void> {
    await this.repository.upsertSnapshot({
      paymentReference: event.payment.paymentReference,
      billerCode: event.payment.billerCode,
      amount: event.payment.amount,
      status: OUR_STATUS_BY_EVENT[event.type],
      billerTransactionId: event.payment.billerTransactionId,
      lastEventType: event.type,
      lastEventAt: new Date(event.occurredAt),
    });
  }

  async reconcile(
    input: ReconcileInput,
    actorUserId: string,
  ): Promise<ReconciliationRunRecord> {
    const billerCode = input.billerCode?.trim().toUpperCase();
    if (!billerCode) {
      throw new BadRequestException('billerCode is required');
    }
    if (Boolean(input.from) !== Boolean(input.to)) {
      throw new BadRequestException('from and to must be given together');
    }

    const rows = parseSettlementFile(input.csv ?? '');
    const snapshots = await this.repository.findSnapshots(
      rows.map((row) => row.paymentReference),
    );

    let expectedCompleted: typeof snapshots = [];
    if (input.from && input.to) {
      const from = new Date(input.from);
      const to = new Date(input.to);
      if (
        Number.isNaN(from.getTime()) ||
        Number.isNaN(to.getTime()) ||
        from > to
      ) {
        throw new BadRequestException(
          'from/to must be valid ISO dates, from <= to',
        );
      }
      expectedCompleted = await this.repository.findCompletedSnapshots(
        billerCode,
        from,
        to,
      );
    }

    const { matchedRows, differences } = compareSettlement(
      rows,
      snapshots,
      expectedCompleted,
    );
    const run = await this.repository.saveRun({
      billerCode,
      fileName: input.fileName?.trim() || null,
      uploadedBy: actorUserId,
      totalRows: rows.length,
      matchedRows,
      differenceCount: differences.length,
      differences,
    });

    await this.audit.record({
      actorUserId,
      action: 'RECONCILIATION_RUN',
      entityType: 'reconciliation_run',
      entityId: run.id,
      reason: `${billerCode}: ${rows.length} rows, ${differences.length} differences`,
    });
    return run;
  }

  async getRun(id: string): Promise<ReconciliationRunRecord> {
    if (!/^\d+$/.test(id)) {
      throw new BadRequestException('run id must be numeric');
    }
    const run = await this.repository.findRun(id);
    if (!run) throw new NotFoundException(`Reconciliation run ${id} not found`);
    return run;
  }

  listRuns() {
    return this.repository.listRuns(50);
  }
}
