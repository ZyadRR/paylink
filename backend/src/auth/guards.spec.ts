import { UnauthorizedException } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { JwtService } from '@nestjs/jwt';
import { JwtAuthGuard } from './jwt-auth.guard';
import { ROLES_METADATA_KEY } from './roles.decorator';
import { RolesGuard } from './roles.guard';
import { UserRole } from './user-role.enum';

describe('JwtAuthGuard', () => {
  let jwt: Pick<JwtService, 'verifyAsync'>;
  let guard: JwtAuthGuard;
  let request: { headers: { authorization?: string }; user?: unknown };
  let context: {
    switchToHttp: () => { getRequest: () => typeof request };
  };

  beforeEach(() => {
    jwt = { verifyAsync: jest.fn() };
    guard = new JwtAuthGuard(jwt as JwtService);
    request = { headers: { authorization: 'Bearer valid-token' } };
    context = { switchToHttp: () => ({ getRequest: () => request }) };
  });

  it('attaches validated user ID and role to the request', async () => {
    jest.mocked(jwt.verifyAsync).mockResolvedValueOnce({
      sub: '7',
      role: UserRole.CUSTOMER,
    } as never);

    await expect(guard.canActivate(context as never)).resolves.toBe(true);
    expect(request.user).toEqual({ userId: '7', role: UserRole.CUSTOMER });
  });

  it('rejects a missing or malformed bearer header', async () => {
    request.headers.authorization = 'Basic token';

    await expect(guard.canActivate(context as never)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(jwt.verifyAsync).not.toHaveBeenCalled();
  });

  it('rejects invalid or expired tokens and malformed claims', async () => {
    jest.mocked(jwt.verifyAsync).mockRejectedValueOnce(new Error('expired'));
    await expect(guard.canActivate(context as never)).rejects.toThrow(
      'Invalid or expired access token',
    );

    jest.mocked(jwt.verifyAsync).mockResolvedValueOnce({
      sub: '7',
      role: 'ROOT',
    } as never);
    await expect(guard.canActivate(context as never)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});

describe('RolesGuard', () => {
  let reflector: Pick<Reflector, 'getAllAndOverride'>;
  let guard: RolesGuard;
  let roles: UserRole[] | undefined;
  let user: { role: UserRole } | undefined;
  let context: {
    getHandler: () => object;
    getClass: () => object;
    switchToHttp: () => { getRequest: () => { user?: typeof user } };
  };

  beforeEach(() => {
    roles = undefined;
    user = undefined;
    reflector = {
      getAllAndOverride: jest.fn((key) => {
        expect(key).toBe(ROLES_METADATA_KEY);
        return roles;
      }),
    };
    guard = new RolesGuard(reflector as Reflector);
    context = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    };
  });

  it('allows a route with no role metadata', () => {
    expect(guard.canActivate(context as never)).toBe(true);
  });

  it('allows a user whose role is listed', () => {
    roles = [UserRole.SUPPORT, UserRole.ADMIN];
    user = { role: UserRole.SUPPORT };

    expect(guard.canActivate(context as never)).toBe(true);
  });

  it('denies a user whose role is not listed or missing', () => {
    roles = [UserRole.ADMIN];
    user = { role: UserRole.CUSTOMER };
    expect(guard.canActivate(context as never)).toBe(false);

    user = undefined;
    expect(guard.canActivate(context as never)).toBe(false);
  });
});
