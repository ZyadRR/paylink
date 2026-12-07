import type { Wallet } from '../entities/wallet.entity';

export interface CreateWalletData {
  userId: string;
  currency: string;
}

export interface WalletRepository {
  create(data: CreateWalletData): Promise<Wallet>;
  findById(walletId: string): Promise<Wallet | null>;
  findByUserId(userId: string): Promise<Wallet | null>;
}
