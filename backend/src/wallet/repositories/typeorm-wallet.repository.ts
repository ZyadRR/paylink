import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type {
  CreateWalletData,
  WalletRepository,
} from '../domain/wallet.repository';
import { Wallet } from '../entities/wallet.entity';

@Injectable()
export class TypeOrmWalletRepository implements WalletRepository {
  constructor(
    @InjectRepository(Wallet)
    private readonly repository: Repository<Wallet>,
  ) {}

  async create(data: CreateWalletData): Promise<Wallet> {
    const wallet = this.repository.create({
      userId: data.userId,
      currency: data.currency,
    });

    return this.repository.save(wallet);
  }

  findById(walletId: string): Promise<Wallet | null> {
    return this.repository.findOneBy({ walletId });
  }

  findByUserId(userId: string): Promise<Wallet | null> {
    return this.repository.findOneBy({ userId });
  }
}
