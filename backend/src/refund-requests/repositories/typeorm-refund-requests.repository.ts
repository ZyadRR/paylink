import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type EntityManager, type Repository } from 'typeorm';
import { RefundRequestStatus } from '../domain/refund-request-status.enum';
import type {
  CreateRefundRequestFields,
  RefundRequestRecord,
  RefundRequestsRepository,
} from '../domain/refund-requests.repository';
import { RefundRequest } from '../entities/refund-request.entity';

@Injectable()
export class TypeOrmRefundRequestsRepository implements RefundRequestsRepository {
  constructor(
    @InjectRepository(RefundRequest)
    private readonly refundRequests: Repository<RefundRequest>,
  ) {}

  async create(
    fields: CreateRefundRequestFields,
    manager: EntityManager,
  ): Promise<RefundRequestRecord> {
    const repo = manager.getRepository(RefundRequest);
    const entity = repo.create({
      paymentId: fields.paymentId,
      userId: fields.userId,
      reason: fields.reason,
      status: RefundRequestStatus.PENDING,
    });
    const saved = await repo.save(entity);
    return this.toRecord(saved);
  }

  async findById(
    refundRequestId: string,
    manager?: EntityManager,
  ): Promise<RefundRequestRecord | null> {
    const repo = manager
      ? manager.getRepository(RefundRequest)
      : this.refundRequests;
    const row = await repo.findOne({ where: { refundRequestId } });
    return row ? this.toRecord(row) : null;
  }

  async lockById(
    refundRequestId: string,
    manager: EntityManager,
  ): Promise<RefundRequestRecord | null> {
    const row = await manager
      .getRepository(RefundRequest)
      .createQueryBuilder('rr')
      .setLock('pessimistic_write')
      .where('rr.refund_request_id = :refundRequestId', { refundRequestId })
      .getOne();
    return row ? this.toRecord(row) : null;
  }

  async findActiveByPaymentId(
    paymentId: string,
    manager: EntityManager,
  ): Promise<RefundRequestRecord | null> {
    const row = await manager.getRepository(RefundRequest).findOne({
      where: {
        paymentId,
        status: In([RefundRequestStatus.PENDING, RefundRequestStatus.APPROVED]),
      },
    });
    return row ? this.toRecord(row) : null;
  }

  async listAll(manager?: EntityManager): Promise<RefundRequestRecord[]> {
    const repo = manager
      ? manager.getRepository(RefundRequest)
      : this.refundRequests;
    const rows = await repo.find({ order: { refundRequestId: 'DESC' } });
    return rows.map((row) => this.toRecord(row));
  }

  async listByUserId(
    userId: string,
    manager?: EntityManager,
  ): Promise<RefundRequestRecord[]> {
    const repo = manager
      ? manager.getRepository(RefundRequest)
      : this.refundRequests;
    const rows = await repo.find({
      where: { userId },
      order: { refundRequestId: 'DESC' },
    });
    return rows.map((row) => this.toRecord(row));
  }

  async saveDecision(
    refundRequestId: string,
    status: RefundRequestStatus.APPROVED | RefundRequestStatus.REJECTED,
    decidedBy: string,
    decidedAt: Date,
    manager: EntityManager,
  ): Promise<RefundRequestRecord> {
    const repo = manager.getRepository(RefundRequest);
    const row = await repo.findOne({ where: { refundRequestId } });
    if (!row) {
      throw new NotFoundException('Refund request not found');
    }
    row.status = status;
    row.decidedBy = decidedBy;
    row.decidedAt = decidedAt;
    const saved = await repo.save(row);
    return this.toRecord(saved);
  }

  private toRecord(row: RefundRequest): RefundRequestRecord {
    return {
      refundRequestId: row.refundRequestId,
      paymentId: row.paymentId,
      userId: row.userId,
      reason: row.reason,
      status: row.status,
      decidedBy: row.decidedBy,
      decidedAt: row.decidedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
