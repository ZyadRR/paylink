import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Between,
  FindOptionsWhere,
  LessThanOrEqual,
  MoreThanOrEqual,
  Repository,
} from 'typeorm';
import { User } from '../accounts/entities/user.entity';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { Payment } from '../payments/entities/payment.entity';
import type { BlockAccountDto, SearchPaymentsDto } from './dto/support.dto';

export const ACCOUNT_BLOCKED = 'BLOCKED';
export const ACCOUNT_ACTIVE = 'ACTIVE';

@Injectable()
export class SupportService {
  constructor(
    // Read-only access to payments: Payment Processing still owns the table.
    @InjectRepository(Payment) private readonly payments: Repository<Payment>,
    // Support is the one writer of block state on users, and always audits it.
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  searchPayments(query: SearchPaymentsDto): Promise<Payment[]> {
    const where: FindOptionsWhere<Payment> = {};
    if (query.reference) where.paymentReference = query.reference.trim();
    if (query.customerId) where.customerId = query.customerId;
    if (query.status) where.status = query.status as Payment['status'];

    if (query.from || query.to) {
      const from = query.from ? new Date(query.from) : null;
      const to = query.to ? new Date(query.to) : null;
      if (
        (from && Number.isNaN(from.getTime())) ||
        (to && Number.isNaN(to.getTime())) ||
        (from && to && from > to)
      ) {
        throw new BadRequestException(
          'from/to must be valid dates, from <= to',
        );
      }
      where.createdAt =
        from && to
          ? Between(from, to)
          : from
            ? MoreThanOrEqual(from)
            : LessThanOrEqual(to as Date);
    }

    return this.payments.find({
      where,
      order: { createdAt: 'DESC' },
      take: query.limit ?? 50,
    });
  }

  /** The full history of one payment: the payment itself and every notification sent for it. */
  async getPaymentHistory(reference: string) {
    const payment = await this.payments.findOne({
      where: { paymentReference: reference },
    });
    if (!payment) {
      throw new NotFoundException(`Payment ${reference} not found`);
    }
    const notifications = await this.notifications.getForPayment(reference);
    return { payment, notifications };
  }

  async blockAccount(
    userId: string,
    input: BlockAccountDto,
    actorUserId: string,
  ) {
    if (userId === actorUserId) {
      throw new BadRequestException('You cannot block your own account');
    }
    const user = await this.requireUser(userId);
    if (user.accountStatus === ACCOUNT_BLOCKED) {
      throw new ConflictException('Account is already blocked');
    }

    let until: Date | null = null;
    if (input.until) {
      until = new Date(input.until);
      if (Number.isNaN(until.getTime()) || until <= new Date()) {
        throw new BadRequestException('until must be a future date');
      }
    }

    const before = this.view(user);
    user.accountStatus = ACCOUNT_BLOCKED;
    user.blockReason = input.reason.trim();
    user.blockedUntil = until;
    await this.users.save(user);

    await this.audit.record({
      actorUserId,
      action: 'ACCOUNT_BLOCKED',
      entityType: 'user',
      entityId: userId,
      reason: user.blockReason,
      before,
      after: this.view(user),
    });
    return this.view(user);
  }

  async unblockAccount(userId: string, reason: string, actorUserId: string) {
    const user = await this.requireUser(userId);
    if (user.accountStatus !== ACCOUNT_BLOCKED) {
      throw new ConflictException('Account is not blocked');
    }

    const before = this.view(user);
    user.accountStatus = ACCOUNT_ACTIVE;
    user.blockReason = null;
    user.blockedUntil = null;
    await this.users.save(user);

    await this.audit.record({
      actorUserId,
      action: 'ACCOUNT_UNBLOCKED',
      entityType: 'user',
      entityId: userId,
      reason: reason.trim(),
      before,
      after: this.view(user),
    });
    return this.view(user);
  }

  private async requireUser(userId: string): Promise<User> {
    if (!/^\d+$/.test(userId)) {
      throw new BadRequestException('userId must be numeric');
    }
    const user = await this.users.findOne({ where: { userId } });
    if (!user) throw new NotFoundException(`User ${userId} not found`);
    return user;
  }

  private view(user: User) {
    return {
      userId: user.userId,
      accountStatus: user.accountStatus,
      blockReason: user.blockReason,
      blockedUntil: user.blockedUntil,
    };
  }
}
