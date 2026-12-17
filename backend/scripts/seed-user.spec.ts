import argon2 from 'argon2';
import type { DataSource } from 'typeorm';
import { User } from '../src/accounts/entities/user.entity';
import { UserRole } from '../src/auth/user-role.enum';
import { Wallet } from '../src/wallet/entities/wallet.entity';
import { readSeedUserInput, seedUser } from './seed-user';

describe('seed-user', () => {
  const input = {
    name: 'Seed User',
    email: 'seed@example.com',
    phone: '01012345678',
    password: 'seed-password',
    role: UserRole.SUPPORT,
  };

  it('reads and validates environment inputs', () => {
    expect(
      readSeedUserInput({
        SEED_USER_NAME: ' Seed User ',
        SEED_USER_EMAIL: ' SEED@Example.com ',
        SEED_USER_PHONE: ' 01012345678 ',
        SEED_USER_PASSWORD: 'seed-password',
        SEED_USER_ROLE: ' support ',
      }),
    ).toEqual(input);

    expect(() => readSeedUserInput({})).toThrow('are required');
    expect(() =>
      readSeedUserInput({
        SEED_USER_NAME: 'Seed User',
        SEED_USER_EMAIL: 'seed@example.com',
        SEED_USER_PHONE: '01012345678',
        SEED_USER_PASSWORD: 'seed-password',
        SEED_USER_ROLE: 'CUSTOMER',
      }),
    ).toThrow('must be SUPPORT, AGENT or ADMIN');
  });

  it('hashes the password, refuses duplicates, and creates an agent wallet', async () => {
    let users: User[] = [];
    let wallets: Wallet[] = [];
    const repository = {
      findOneBy: jest.fn(async () => users[0] ?? null),
      save: jest.fn(async (value: Partial<User>) => {
        const saved = Object.assign(new User(), value, { userId: '7' });
        users.push(saved);
        return saved;
      }),
    };
    const walletRepository = {
      save: jest.fn(async (value: Partial<Wallet>) => {
        const saved = Object.assign(new Wallet(), value);
        wallets.push(saved);
        return saved;
      }),
    };
    const dataSource = {
      getRepository: jest.fn((entity: unknown) =>
        entity === User ? repository : walletRepository,
      ),
    } as unknown as DataSource;

    const support = await seedUser(dataSource, input);
    const savedUser = users[0] as User;
    expect(savedUser.passwordHash).not.toBe(input.password);
    expect(savedUser.passwordHash).toMatch(/^\$argon2id\$/);
    await expect(
      argon2.verify(savedUser.passwordHash, input.password),
    ).resolves.toBe(true);
    expect(support).toEqual({
      userId: '7',
      role: UserRole.SUPPORT,
      walletCreated: false,
    });
    expect(wallets).toHaveLength(0);

    await expect(seedUser(dataSource, input)).rejects.toThrow(
      'A user with this email already exists',
    );

    users = [];
    const agent = await seedUser(dataSource, {
      ...input,
      role: UserRole.AGENT,
    });
    expect(agent.walletCreated).toBe(true);
    expect(wallets).toEqual([
      expect.objectContaining({ userId: '7', currency: 'EGP' }),
    ]);
  });
});
