import { SetMetadata } from '@nestjs/common';
import type { UserRole } from './user-role.enum';

export const ROLES_METADATA_KEY = 'paylink:roles';

export const Roles = (...roles: UserRole[]) =>
  SetMetadata(ROLES_METADATA_KEY, roles);
