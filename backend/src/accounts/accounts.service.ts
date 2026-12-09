import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import argon2 from 'argon2';
import { Repository } from 'typeorm';
import { UserRole } from '../auth/user-role.enum';
import { WalletService } from '../wallet/wallet.service';
import { User } from './entities/user.entity';

export interface PublicUser {
  userId: string;
  fullName: string;
  email: string;
  phone: string;
  role: UserRole;
  verificationLevel: string;
  accountStatus: string;
  createdAt: Date;
}

export interface RegisterCustomerInput {
  fullName: string;
  email: string;
  phone: string;
  password: string;
}

@Injectable()
export class AccountsService {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly wallets: WalletService,
  ) {}

  async registerCustomer(input: RegisterCustomerInput) {
    const email = input.email.trim().toLowerCase();
    const existing = await this.users.findOneBy({ email });

    if (existing) {
      throw new ConflictException('Email already registered');
    }

    const passwordHash = await argon2.hash(input.password, {
      type: argon2.argon2id,
    });
    const user = this.users.create({
      fullName: input.fullName.trim(),
      email,
      phone: input.phone.trim(),
      passwordHash,
      role: UserRole.CUSTOMER,
      verificationLevel: 'BASIC',
    });

    let savedUser: User;
    try {
      savedUser = await this.users.save(user);
    } catch (error) {
      if (this.isEmailUniqueViolation(error)) {
        throw new ConflictException('Email already registered');
      }
      throw error;
    }

    try {
      const wallet = await this.wallets.createWallet(savedUser.userId);
      return {
        user: this.toPublicUser(savedUser),
        wallet: { walletId: wallet.walletId, currency: wallet.currency },
      };
    } catch (error) {
      await this.users.delete({ userId: savedUser.userId });
      throw error;
    }
  }

  findByEmail(email: string): Promise<User | null> {
    return this.users.findOneBy({ email: email.trim().toLowerCase() });
  }

  async upgradeToVerified(userId: string): Promise<PublicUser> {
    const user = await this.users.findOneBy({ userId });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (user.verificationLevel !== 'VERIFIED') {
      user.verificationLevel = 'VERIFIED';
      await this.users.save(user);
    }

    return this.toPublicUser(user);
  }

  toPublicUser(user: User): PublicUser {
    return {
      userId: user.userId,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      role: user.role as UserRole,
      verificationLevel: user.verificationLevel,
      accountStatus: user.accountStatus,
      createdAt: user.createdAt,
    };
  }

  private isEmailUniqueViolation(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) {
      return false;
    }

    const queryError = error as {
      code?: string;
      driverError?: { code?: string; constraint?: string };
    };
    return (
      queryError.driverError?.code === '23505' ||
      queryError.code === '23505'
    );
  }
}
