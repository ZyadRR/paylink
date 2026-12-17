import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { randomUUID } from 'node:crypto';
import Decimal from 'decimal.js';
import { User } from '../accounts/entities/user.entity';
import { UserRole } from '../auth/user-role.enum';
import { CommissionService } from '../commission/commission.service';
import { ServiceType } from '../fee/domain/service-type.enum';
import { FeeService } from '../fee/fee.service';
import { LimitService } from '../limit/limit.service';
import { WalletService } from '../wallet/wallet.service';
import { WalletViewService } from '../wallet/wallet-view.service';
import { FraudService } from '../fraud/fraud.service';
import { Payment } from './entities/payment.entity';
import { PaymentStatus } from './payment-status.enum';
import { assertPaymentTransition } from './state/payment-state';
import {
  BILLER_ADAPTER_REGISTRY,
 type BillerAdapterRegistry,
} from './ports/biller-registry.port';
import {
  PAYMENT_EVENT_PUBLISHER,
 type PaymentEventPublisher,
} from './payment-events';

const BILLER_TIMEOUT_MS = 10_000;
const SERVICE_MAP: Record<string, ServiceType> = {
  ELECTRICITY: ServiceType.ELECTRICITY,
  WATER: ServiceType.WATER,
  MOBILE_TOPUP: ServiceType.MOBILE_TOPUP,
  INTERNET: ServiceType.INTERNET,
};

@Injectable()
export class PaymentService {
  constructor(
    @InjectRepository(Payment) private readonly payments: Repository<Payment>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly walletService: WalletService,
    private readonly walletViews: WalletViewService,
    private readonly feeService: FeeService,
    private readonly limitService: LimitService,
    private readonly commissionService: CommissionService,
    private readonly fraudService: FraudService,
    @Optional()
    @Inject(BILLER_ADAPTER_REGISTRY)
    private readonly billers?: BillerAdapterRegistry,
    @Optional()
    @Inject(PAYMENT_EVENT_PUBLISHER)
    private readonly events?: PaymentEventPublisher,
  ) {}

  async inquire(input: {
    billerCode: string;
    serviceCode: string;
    accountReference: string;
  }): Promise<{
    amount: string;
    fee: string;
    total: string;
    billerReference: string;
  }> {
    const adapter = this.getAdapter(input.billerCode);
    const result = await adapter.inquiry({
      serviceCode: input.serviceCode,
      accountReference: input.accountReference,
    });
    const service = this.toServiceType(input.serviceCode);
    const fee = await this.feeService.calculate(
      service,
      result.amount,
      new Date(),
    );
    const feeAmount = new Decimal(fee.fee);
    return {
      amount: new Decimal(result.amount).toFixed(2),
      fee: feeAmount.toFixed(2),
      total: new Decimal(result.amount).plus(feeAmount).toFixed(2),
      billerReference: result.billerReference,
    };
  }

  async pay(
    customerId: string,
    idempotencyKey: string,
    input: {
      billerCode: string;
      serviceCode: string;
      accountReference: string;
    },
    agentId?: string,
  ): Promise<Payment> {
    const key = idempotencyKey?.trim();
    if (!key || key.length > 128)
      throw new BadRequestException(
        'A valid Idempotency-Key header is required',
      );
    const existing = await this.payments.findOne({
      where: { customerId, idempotencyKey: key },
    });
    if (existing) return existing;

    const customer = await this.users.findOne({
      where: { userId: customerId },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    const wallet = await this.walletViews.getOwnedWallet(customerId);
    if (agentId) {
      const agent = await this.users.findOne({ where: { userId: agentId } });
      if (
        !agent ||
        agent.role !== UserRole.AGENT ||
        agent.accountStatus !== 'ACTIVE'
      )
        throw new ForbiddenException(
          'A valid active agent account is required',
        );
    }
    const limits = await this.limitService.getLimits(
      customer.verificationLevel,
    );
    const billerInquiry = await this.getAdapter(input.billerCode).inquiry({
      serviceCode: input.serviceCode,
      accountReference: input.accountReference,
    });
    const amount = new Decimal(billerInquiry.amount);
    if (
      !amount.isFinite() ||
      amount.decimalPlaces() > 2 ||
      !amount.isPositive()
    )
      throw new BadRequestException('Invalid payment amount');
    const serviceType = this.toServiceType(input.serviceCode);
    const feeResult = await this.feeService.calculate(
      serviceType,
      amount.toFixed(2),
      new Date(),
    );
    const fee = new Decimal(feeResult.fee);
    const total = amount.plus(fee);

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const today = await this.payments
      .createQueryBuilder('p')
      .select('COALESCE(SUM(p.amount), 0)', 'sum')
      .where('p.customerId = :customerId', { customerId })
      .andWhere('p.createdAt >= :todayStart', { todayStart })
      .andWhere('p.status IN (:...statuses)', {
        statuses: [
          PaymentStatus.FUNDS_HELD,
          PaymentStatus.SENT_TO_BILLER,
          PaymentStatus.COMPLETED,
          PaymentStatus.UNKNOWN,
        ],
      })
      .getRawOne<{ sum: string }>();
    const recentCount = await this.payments
      .createQueryBuilder('p')
      .where('p.customerId = :customerId', { customerId })
      .andWhere("p.createdAt >= NOW() - INTERVAL '60 seconds'")
      .getCount();
    if (recentCount >= 5) {
      customer.blockedUntil = new Date(Date.now() + 10 * 60 * 1000);
      customer.blockReason = 'Velocity limit exceeded';
      await this.users.save(customer);
    }
    await this.fraudService.assertAllowed({
      customerId,
      verificationLevel: customer.verificationLevel,
      amount: amount.toFixed(2),
      dailyLimit: limits.dailyLimit,
      accountStatus: customer.accountStatus,
      blockedUntil: customer.blockedUntil,
      now: new Date(),
      recentPaymentCount: recentCount,
      todayPaidAmount: today?.sum ?? '0',
    });
    if (
      amount.lessThan(limits.perPaymentMin) ||
      amount.greaterThan(limits.perPaymentMax)
    )
      throw new BadRequestException(
        'Payment is outside the configured per-payment limits',
      );

    const payment = this.payments.create({
      paymentReference: randomUUID(),
      customerId,
      agentId: agentId ?? null,
      walletId: wallet.walletId,
      holdId: null,
      idempotencyKey: key,
      billerCode: input.billerCode,
      serviceCode: input.serviceCode,
      accountReference: input.accountReference,
      billerReference: null,
      billerTransactionId: null,
      amount: amount.toFixed(2),
      feeAmount: fee.toFixed(2),
      totalAmount: total.toFixed(2),
      status: PaymentStatus.INITIATED,
      failureCode: null,
      failureMessage: null,
      lastBillerCheckAt: null,
    });
    let saved: Payment;
    try {
      saved = await this.payments.save(payment);
    } catch (error) {
      const winner = await this.payments.findOne({
        where: { customerId, idempotencyKey: key },
      });
      if (winner) return winner;
      throw error;
    }

    try {
      const hold = await this.walletService.hold(
        wallet.walletId,
        total.toFixed(2),
        saved.paymentId,
        { actorUserId: customerId, reason: 'bill payment hold' },
      );
      saved.holdId = hold.holdId;
      await this.transition(saved, PaymentStatus.FUNDS_HELD);
      saved.billerReference = billerInquiry.billerReference;
      await this.transition(saved, PaymentStatus.SENT_TO_BILLER);
      const response = await this.withTimeout(
        this.getAdapter(input.billerCode).pay({
          paymentReference: saved.paymentReference,
          billerReference: billerInquiry.billerReference,
          amount: amount.toFixed(2),
          currency: 'EGP',
        }),
      );
      if (response.outcome === 'ACCEPTED') {
        saved.billerTransactionId = response.billerTransactionId;
        saved.lastBillerCheckAt = new Date();
        await this.transition(saved, PaymentStatus.UNKNOWN);
        await this.emit('PaymentUnknown', saved);
        return saved;
      }
      if (response.outcome === 'FAILED') {
        saved.failureCode = response.reasonCode;
        saved.failureMessage = response.message;
        await this.walletService.release(hold.holdId, {
          actorUserId: customerId,
          reason: 'biller rejected payment',
        });
        await this.transition(saved, PaymentStatus.FAILED);
        await this.transition(saved, PaymentStatus.REFUNDED);
        await this.emit('PaymentFailed', saved);
        return saved;
      }
      saved.billerTransactionId = response.billerTransactionId;
      await this.walletService.charge(hold.holdId, {
        actorUserId: customerId,
        reason: 'biller confirmed payment',
      });
      await this.transition(saved, PaymentStatus.COMPLETED);
      if (agentId) {
        const agentWallet = await this.walletViews.getOwnedWallet(agentId);
        await this.commissionService.creditForPayment(
          saved.paymentId,
          agentWallet.walletId,
          fee.toFixed(2),
        );
      }
      await this.emit('PaymentCompleted', saved);
      return saved;
    } catch (error) {
      if (saved.status === PaymentStatus.SENT_TO_BILLER) {
        await this.transition(saved, PaymentStatus.UNKNOWN);
        await this.emit('PaymentUnknown', saved);
        return saved;
      }
      if (saved.status === PaymentStatus.INITIATED) {
        saved.failureMessage =
          error instanceof Error ? error.message : 'Payment rejected';
        await this.transition(saved, PaymentStatus.REJECTED);
      }
      throw error;
    }
  }

  async resolveUnknown(paymentReference: string): Promise<Payment> {
    const payment = await this.payments.findOne({
      where: { paymentReference, status: PaymentStatus.UNKNOWN },
    });
    if (!payment) throw new NotFoundException('Unknown payment not found');
    const result = await this.getAdapter(payment.billerCode).queryStatus(
      payment.paymentReference,
    );
    payment.lastBillerCheckAt = new Date();
    if (result.outcome === 'PENDING') return this.payments.save(payment);
    if (result.outcome === 'PAID') {
      payment.billerTransactionId = result.billerTransactionId;
      if (payment.holdId)
        await this.walletService.charge(payment.holdId, {
          actorUserId: null,
          reason: 'biller later confirmed payment',
        });
      await this.transition(payment, PaymentStatus.COMPLETED);
      if (payment.agentId) {
        const agentWallet = await this.walletViews.getOwnedWallet(
          payment.agentId,
        );
        await this.commissionService.creditForPayment(
          payment.paymentId,
          agentWallet.walletId,
          payment.feeAmount,
        );
      }
      await this.emit('PaymentCompleted', payment);
      return payment;
    }
    payment.failureCode = result.reasonCode;
    payment.failureMessage = result.message;
    if (payment.holdId)
      await this.walletService.release(payment.holdId, {
        actorUserId: null,
        reason: 'biller later confirmed failure',
      });
    await this.transition(payment, PaymentStatus.FAILED);
    await this.transition(payment, PaymentStatus.REFUNDED);
    await this.emit('PaymentFailed', payment);
    return payment;
  }

  async getByReference(reference: string, userId: string): Promise<Payment> {
    const payment = await this.payments.findOne({
      where: { paymentReference: reference, customerId: userId },
    });
    if (!payment) throw new NotFoundException('Payment not found');
    return payment;
  }

  private async transition(
    payment: Payment,
    next: PaymentStatus,
  ): Promise<void> {
    assertPaymentTransition(payment.status, next);
    payment.status = next;
    await this.payments.save(payment);
  }
  private getAdapter(code: string) {
    if (!this.billers)
      throw new ServiceUnavailableException(
        'Biller adapters are not registered yet',
      );
    return this.billers.get(code);
  }
  private toServiceType(code: string): ServiceType {
    const type = SERVICE_MAP[code.toUpperCase()];
    if (!type)
      throw new BadRequestException(`Unsupported service code: ${code}`);
    return type;
  }
  private async emit(
    type: 'PaymentCompleted' | 'PaymentFailed' | 'PaymentUnknown',
    payment: Payment,
  ): Promise<void> {
    if (this.events) await this.events.publish({ type, payment });
  }
  private async withTimeout<T>(promise: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('Biller timeout')),
            BILLER_TIMEOUT_MS,
          );
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
