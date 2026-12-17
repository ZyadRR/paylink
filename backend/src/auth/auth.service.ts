import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import argon2 from 'argon2';
import { AccountsService } from '../accounts/accounts.service';
import { UserRole } from './user-role.enum';

export interface LoginResult {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: ReturnType<AccountsService['toPublicUser']>;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly accounts: AccountsService,
    private readonly jwt: JwtService,
  ) {}

  async login(email: string, password: string): Promise<LoginResult> {
    const user = await this.accounts.findByEmail(email);
    let passwordMatches = false;

    if (user) {
      try {
        passwordMatches = await argon2.verify(user.passwordHash, password);
      } catch {
        passwordMatches = false;
      }
    }

    const validRoles = new Set<string>(Object.values(UserRole));
    if (!user || !passwordMatches || !validRoles.has(user.role)) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const accessToken = await this.jwt.signAsync({
      sub: user.userId,
      role: user.role,
    });

    return {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: 3600,
      user: this.accounts.toPublicUser(user),
    };
  }
}
