import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, Repository } from 'typeorm';
import type {
  Difference,
  DifferenceType,
  PaymentSnapshot,
  ReconciliationRepository,
  ReconciliationRunRecord,
} from '../domain/reconciliation.types';
import {
  ReconciliationDifference,
  ReconciliationPaymentSnapshot,
  ReconciliationRun,
} from '../entities/reconciliation.entity';

@Injectable()
export class TypeOrmReconciliationRepository implements ReconciliationRepository {
  constructor(
    @InjectRepository(ReconciliationPaymentSnapshot)
    private readonly snapshots: Repository<ReconciliationPaymentSnapshot>,
    @InjectRepository(ReconciliationRun)
    private readonly runs: Repository<ReconciliationRun>,
    @InjectRepository(ReconciliationDifference)
    private readonly differences: Repository<ReconciliationDifference>,
  ) {}

  async upsertSnapshot(s: PaymentSnapshot): Promise<void> {
    // An older event (redelivery, out-of-order) must not overwrite a newer state.
    await this.snapshots.query(
      `INSERT INTO reconciliation_payment_snapshots
         (payment_reference, biller_code, amount, status, biller_transaction_id,
          last_event_type, last_event_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now())
       ON CONFLICT (payment_reference) DO UPDATE SET
         biller_code = EXCLUDED.biller_code,
         amount = EXCLUDED.amount,
         status = EXCLUDED.status,
         biller_transaction_id = COALESCE(EXCLUDED.biller_transaction_id,
                                          reconciliation_payment_snapshots.biller_transaction_id),
         last_event_type = EXCLUDED.last_event_type,
         last_event_at = EXCLUDED.last_event_at,
         updated_at = now()
       WHERE reconciliation_payment_snapshots.last_event_at <= EXCLUDED.last_event_at`,
      [
        s.paymentReference,
        s.billerCode,
        s.amount,
        s.status,
        s.billerTransactionId,
        s.lastEventType,
        s.lastEventAt,
      ],
    );
  }

  async findSnapshots(refs: string[]): Promise<PaymentSnapshot[]> {
    if (refs.length === 0) return [];
    return (await this.snapshots.find({
      where: { paymentReference: In(refs) },
    })) as PaymentSnapshot[];
  }

  async findCompletedSnapshots(
    billerCode: string,
    from: Date,
    to: Date,
  ): Promise<PaymentSnapshot[]> {
    return (await this.snapshots.find({
      where: {
        billerCode,
        status: 'COMPLETED',
        lastEventAt: Between(from, to),
      },
    })) as PaymentSnapshot[];
  }

  async saveRun(
    run: Omit<ReconciliationRunRecord, 'id' | 'createdAt'>,
  ): Promise<ReconciliationRunRecord> {
    return this.runs.manager.transaction(async (manager) => {
      const saved = await manager.save(
        manager.create(ReconciliationRun, {
          billerCode: run.billerCode,
          fileName: run.fileName,
          uploadedBy: run.uploadedBy,
          totalRows: run.totalRows,
          matchedRows: run.matchedRows,
          differenceCount: run.differenceCount,
        }),
      );
      if (run.differences.length > 0) {
        await manager.insert(
          ReconciliationDifference,
          run.differences.map((d) => ({ ...d, runId: saved.id })),
        );
      }
      return { ...run, id: saved.id, createdAt: saved.createdAt };
    });
  }

  async findRun(id: string): Promise<ReconciliationRunRecord | null> {
    const run = await this.runs.findOne({ where: { id } });
    if (!run) return null;
    const rows = await this.differences.find({
      where: { runId: id },
      order: { id: 'ASC' },
    });
    return {
      id: run.id,
      billerCode: run.billerCode,
      fileName: run.fileName,
      uploadedBy: run.uploadedBy,
      totalRows: run.totalRows,
      matchedRows: run.matchedRows,
      differenceCount: run.differenceCount,
      createdAt: run.createdAt,
      differences: rows.map((d): Difference => ({
        type: d.type as DifferenceType,
        paymentReference: d.paymentReference,
        ourStatus: d.ourStatus,
        billerStatus: d.billerStatus,
        ourAmount: d.ourAmount,
        billerAmount: d.billerAmount,
        flaggedForSupport: d.flaggedForSupport,
      })),
    };
  }

  async listRuns(limit: number) {
    return this.runs.find({ order: { createdAt: 'DESC' }, take: limit });
  }
}
