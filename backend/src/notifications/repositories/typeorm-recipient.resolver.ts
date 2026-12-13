import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../../accounts/entities/user.entity';
import type {
  Recipient,
  RecipientResolver,
} from '../domain/notification.types';

/** Read-only lookup of contact details. The users table is owned by Accounts. */
@Injectable()
export class TypeOrmRecipientResolver implements RecipientResolver {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  async resolve(customerId: string): Promise<Recipient | null> {
    const user = await this.users.findOne({ where: { userId: customerId } });
    if (!user) return null;
    return {
      userId: user.userId,
      phone: user.phone || null,
      email: user.email || null,
    };
  }
}
