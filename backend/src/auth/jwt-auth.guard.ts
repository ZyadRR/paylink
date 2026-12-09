import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import type { AuthenticatedUser } from './authenticated-user.interface';
import { UserRole } from './user-role.enum';

interface JwtClaims {
  sub?: unknown;
  role?: unknown;
}

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

const roles = new Set<string>(Object.values(UserRole));

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwtService: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.headers.authorization;
    const [scheme, token] = authorization?.split(' ') ?? [];

    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Bearer access token is required');
    }

    try {
      const claims = await this.jwtService.verifyAsync<JwtClaims>(token);

      if (
        typeof claims.sub !== 'string' ||
        typeof claims.role !== 'string' ||
        !roles.has(claims.role)
      ) {
        throw new UnauthorizedException('Invalid access token');
      }

      request.user = {
        userId: claims.sub,
        role: claims.role as UserRole,
      };
      return true;
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }
  }
}
