import type { UserRole } from './user-role.enum';

export interface AuthenticatedUser {
  userId: string;
  role: UserRole;
}
