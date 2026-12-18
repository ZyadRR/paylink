import { QueryFailedError, type Repository } from 'typeorm';
import type { Notification } from '../entities/notification.entity';
import { TypeOrmNotificationRepository } from './typeorm-notification.repository';
import { TypeOrmRecipientResolver } from './typeorm-recipient.resolver';
import type { User } from '../../accounts/entities/user.entity';

const input = {
  paymentReference: 'PAY-1',
  eventType: 'PaymentCompleted',
  channel: 'SMS' as const,
  recipient: '+2010',
  subject: 's',
  body: 'b',
};

const uniqueViolation = () =>
  new QueryFailedError(
    'INSERT',
    [],
    Object.assign(new Error('dup'), { code: '23505' }),
  );

describe('TypeOrmNotificationRepository', () => {
  let typeorm: {
    create: jest.Mock;
    save: jest.Mock;
    update: jest.Mock;
    find: jest.Mock;
  };
  let repository: TypeOrmNotificationRepository;

  beforeEach(() => {
    typeorm = {
      create: jest.fn((v: unknown) => v),
      save: jest.fn((v: unknown) =>
        Promise.resolve({ id: '1', ...(v as object) }),
      ),
      update: jest.fn().mockResolvedValue(undefined),
      find: jest.fn().mockResolvedValue([]),
    };
    repository = new TypeOrmNotificationRepository(
      typeorm as unknown as Repository<Notification>,
    );
  });

  it('creates a notification', async () => {
    await expect(repository.createIfAbsent(input)).resolves.toMatchObject({
      id: '1',
      paymentReference: 'PAY-1',
    });
  });

  it('returns null when the unique (payment, event, channel) row already exists', async () => {
    typeorm.save.mockRejectedValue(uniqueViolation());
    await expect(repository.createIfAbsent(input)).resolves.toBeNull();
  });

  it('rethrows any other database error', async () => {
    typeorm.save.mockRejectedValue(new Error('connection lost'));
    await expect(repository.createIfAbsent(input)).rejects.toThrow(
      'connection lost',
    );
  });

  it('truncates a long error message to the column size on update', async () => {
    await repository.update('1', {
      status: 'UNDELIVERED',
      lastError: 'x'.repeat(400),
    });
    const patch = typeorm.update.mock.calls[0][1] as { lastError: string };
    expect(patch.lastError).toHaveLength(255);
  });

  it('updates without an error message', async () => {
    await repository.update('1', { status: 'SENT', lastError: null });
    expect(typeorm.update).toHaveBeenCalledWith(
      { id: '1' },
      { status: 'SENT', lastError: null },
    );
  });

  it('lists a payment history oldest first', async () => {
    await repository.findByPaymentReference('PAY-1');
    expect(typeorm.find).toHaveBeenCalledWith({
      where: { paymentReference: 'PAY-1' },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
  });
});

describe('TypeOrmRecipientResolver', () => {
  const resolver = (found: unknown) =>
    new TypeOrmRecipientResolver({
      findOne: jest.fn().mockResolvedValue(found),
    } as unknown as Repository<User>);

  it('returns contact details', async () => {
    await expect(
      resolver({ userId: '7', phone: '+2010', email: 'a@b.c' }).resolve('7'),
    ).resolves.toEqual({ userId: '7', phone: '+2010', email: 'a@b.c' });
  });

  it('turns blank contact fields into null', async () => {
    await expect(
      resolver({ userId: '7', phone: '', email: '' }).resolve('7'),
    ).resolves.toEqual({ userId: '7', phone: null, email: null });
  });

  it('returns null for an unknown user', async () => {
    await expect(resolver(null).resolve('404')).resolves.toBeNull();
  });
});
