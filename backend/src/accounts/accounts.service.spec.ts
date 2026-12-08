import { ConflictException, NotFoundException } from '@nestjs/common';
import argon2 from 'argon2';
import type { Repository } from 'typeorm';
import { UserRole } from '../auth/user-role.enum';
import { WalletService } from '../wallet/wallet.service';
import { User } from './entities/user.entity';
import { AccountsService } from './accounts.service';

describe('AccountsService', () => {
  let repository: Pick<Repository<User>, 'create' | 'delete' | 'findOneBy' | 'save'>;
  let wallets: Pick<WalletService, 'createWallet'>;
  let service: AccountsService;

  beforeEach(() => {
    repository = {
      create: jest.fn((input) => input as User),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
      findOneBy: jest.fn(),
      save: jest.fn(async (user) =>
        Object.assign(user as User, {
          userId: '7',
          accountStatus: 'ACTIVE',
          createdAt: new Date('2026-01-01T00:00:00Z'),
        }),
      ),
    };
    wallets = {
      createWallet: jest.fn().mockResolvedValue({
        walletId: '9',
        currency: 'EGP',
      }),
    };
    service = new AccountsService(
      repository as Repository<User>,
      wallets as WalletService,
    );
  });

  it('creates a BASIC CUSTOMER, hashes the password, and returns a wallet', async () => {
    jest.mocked(repository.findOneBy).mockResolvedValueOnce(null);

    const result = await service.registerCustomer({
      fullName: ' Amina Hassan ',
      email: ' AMINA@example.com ',
      phone: ' 01012345678 ',
      password: 'plain-secret',
    });

    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        fullName: 'Amina Hassan',
        email: 'amina@example.com',
        phone: '01012345678',
        role: UserRole.CUSTOMER,
        verificationLevel: 'BASIC',
      }),
    );
    const savedUser = jest.mocked(repository.save).mock.calls[0]?.[0] as User;
    expect(savedUser.passwordHash).not.toBe('plain-secret');
    expect(savedUser.passwordHash).toMatch(/^\$argon2id\$/);
    await expect(argon2.verify(savedUser.passwordHash, 'plain-secret')).resolves.toBe(
      true,
    );
    expect(wallets.createWallet).toHaveBeenCalledWith('7');
    expect(result.wallet).toEqual({ walletId: '9', currency: 'EGP' });
    expect(result.user).not.toHaveProperty('passwordHash');
  });

  it('rejects a duplicate email before hashing or creating a wallet', async () => {
    jest.mocked(repository.findOneBy).mockResolvedValueOnce({} as User);

    await expect(
      service.registerCustomer({
        fullName: 'Amina',
        email: 'amina@example.com',
        phone: '01012345678',
        password: 'plain-secret',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(repository.save).not.toHaveBeenCalled();
    expect(wallets.createWallet).not.toHaveBeenCalled();
  });

  it('maps a concurrent database email-uniqueness violation to ConflictException', async () => {
    jest.mocked(repository.findOneBy).mockResolvedValueOnce(null);
    jest
      .mocked(repository.save)
      .mockRejectedValueOnce({ driverError: { code: '23505' } });

    await expect(
      service.registerCustomer({
        fullName: 'Amina',
        email: 'amina@example.com',
        phone: '01012345678',
        password: 'plain-secret',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('deletes the newly-created account if wallet creation fails', async () => {
    jest.mocked(repository.findOneBy).mockResolvedValueOnce(null);
    jest.mocked(wallets.createWallet).mockRejectedValueOnce(new Error('wallet failed'));

    await expect(
      service.registerCustomer({
        fullName: 'Amina',
        email: 'amina@example.com',
        phone: '01012345678',
        password: 'plain-secret',
      }),
    ).rejects.toThrow('wallet failed');
    expect(repository.delete).toHaveBeenCalledWith({ userId: '7' });
  });

  it('normalizes email lookups', async () => {
    jest.mocked(repository.findOneBy).mockResolvedValueOnce(null);

    await service.findByEmail(' AMINA@Example.com ');

    expect(repository.findOneBy).toHaveBeenCalledWith({
      email: 'amina@example.com',
    });
  });

  it('returns NotFoundException for an unknown account verification target', async () => {
    jest.mocked(repository.findOneBy).mockResolvedValueOnce(null);

    await expect(service.upgradeToVerified('404')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('upgrades BASIC to VERIFIED and makes repeated approval idempotent', async () => {
    const user = {
      userId: '7',
      fullName: 'Amina',
      email: 'amina@example.com',
      phone: '01012345678',
      passwordHash: 'secret-hash',
      role: UserRole.CUSTOMER,
      verificationLevel: 'BASIC',
      accountStatus: 'ACTIVE',
      createdAt: new Date('2026-01-01T00:00:00Z'),
    } as User;
    jest
      .mocked(repository.findOneBy)
      .mockResolvedValueOnce(user)
      .mockResolvedValueOnce(
        Object.assign({}, user, { verificationLevel: 'VERIFIED' }) as User,
      );

    const verified = await service.upgradeToVerified('7');
    const repeated = await service.upgradeToVerified('7');

    expect(repository.save).toHaveBeenCalledTimes(1);
    expect(verified.verificationLevel).toBe('VERIFIED');
    expect(repeated.verificationLevel).toBe('VERIFIED');
    expect(verified).not.toHaveProperty('passwordHash');
  });
});
