import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Decimal from 'decimal.js';
import { WalletService } from '../wallet/wallet.service';
import type { CommissionRepository, CommissionRecord } from './domain/commission.model';

@Injectable()
export class CommissionService {
  private readonly rate: Decimal;

  constructor(
    private readonly commissions: CommissionRepository,
    private readonly walletService: WalletService,
    config: ConfigService,
  ) {
    this.rate = new Decimal(config.get<string>('COMMISSION_RATE') ?? '0.40');
  }

  async creditForPayment(
    paymentId: string,
    agentWalletId: string,
    fee: string | Decimal,
  ): Promise<CommissionRecord | null> {
    void this.commissions;
    void this.walletService;
    void paymentId;
    void agentWalletId;
    void fee;
    void this.rate;
    return null;
  }
}
