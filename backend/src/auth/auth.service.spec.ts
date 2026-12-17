import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import argon2 from 'argon2';
import { AccountsService } from '../accounts/accounts.service';
import { UserRole } from './user-role.enum';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  let accounts: Pick<AccountsService, 'findByEmail' | 'toPublicUser'>;
  let jwt: Pick<JwtService, 'signAsync'>;
  let service: AuthService;

  beforeEach(() => {
    accounts = {
      findByEmail: jest.fn(),
      toPublicUser: jest.fn((user) => ({
        userId: user.userId,
        email: user.email,
        role: user.role as UserRole,
      }) as ReturnType<AccountsService['toPublicUser']>),
    };
    jwt = { signAsync: jest.fn().mockResolvedValue('signed-jwt') };
    service = new AuthService(accounts as AccountsService, jwt as JwtService);
  });

  it('verifies Argon2id credentials and signs a one-hour JWT with user ID and role', async () => {
    const user = {
      userId: '7',
      email: 'amina@example.com',
      role: UserRole.CUSTOMER,
      passwordHash: await argon2.hash('correct-password', {
        type: argon2.argon2id,
      }),
    };
    jest.mocked(accounts.findByEmail).mockResolvedValueOnce(user as never);

    await expect(
      service.login('amina@example.com', 'correct-password'),
    ).resolves.toMatchObject({
      accessToken: 'signed-jwt',
      tokenType: 'Bearer',
      expiresIn: 3600,
      user: { userId: '7', role: UserRole.CUSTOMER },
    });
    expect(jwt.signAsync).toHaveBeenCalledWith({
      sub: '7',
      role: UserRole.CUSTOMER,
    });
  });

  it('rejects unknown email and wrong password with the same UnauthorizedException', async () => {
    jest.mocked(accounts.findByEmail).mockResolvedValueOnce(null);
    await expect(
      service.login('missing@example.com', 'wrong'),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    jest.mocked(accounts.findByEmail).mockResolvedValueOnce({
      userId: '7',
      email: 'amina@example.com',
      role: UserRole.CUSTOMER,
      passwordHash: await argon2.hash('correct-password', {
        type: argon2.argon2id,
      }),
    } as never);
    await expect(
      service.login('amina@example.com', 'wrong'),
    ).rejects.toThrow('Invalid email or password');
  });

  it('rejects unsupported database roles', async () => {
    jest.mocked(accounts.findByEmail).mockResolvedValueOnce({
      userId: '7',
      email: 'amina@example.com',
      role: 'ROOT',
      passwordHash: await argon2.hash('correct-password', {
        type: argon2.argon2id,
      }),
    } as never);

    await expect(
      service.login('amina@example.com', 'correct-password'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(jwt.signAsync).not.toHaveBeenCalled();
  });
});
