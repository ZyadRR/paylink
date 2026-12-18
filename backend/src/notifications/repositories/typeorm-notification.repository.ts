import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import type {
  CreateNotificationInput,
  NotificationRecord,
  NotificationRepository,
} from '../domain/notification.types';
import { Notification } from '../entities/notification.entity';

const UNIQUE_VIOLATION = '23505';

@Injectable()
export class TypeOrmNotificationRepository implements NotificationRepository {
  constructor(
    @InjectRepository(Notification)
    private readonly repository: Repository<Notification>,
  ) {}

  async createIfAbsent(
    input: CreateNotificationInput,
  ): Promise<NotificationRecord | null> {
    try {
      return await this.repository.save(this.repository.create(input));
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string } | undefined)?.code ===
          UNIQUE_VIOLATION
      ) {
        return null;
      }
      throw error;
    }
  }

  async update(
    id: string,
    patch: Partial<
      Pick<NotificationRecord, 'status' | 'attempts' | 'lastError'>
    >,
  ): Promise<void> {
    await this.repository.update(
      { id },
      {
        ...patch,
        lastError: patch.lastError?.slice(0, 255) ?? patch.lastError,
      },
    );
  }

  findByPaymentReference(
    paymentReference: string,
  ): Promise<NotificationRecord[]> {
    return this.repository.find({
      where: { paymentReference },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
  }
}
