import { ForbiddenException } from '@nestjs/common';
import { AuthenticatedUser } from './auth-types';

export function isSuperAdmin(user: AuthenticatedUser): boolean {
  return Array.isArray(user.roles) && user.roles.includes('SUPER_ADMIN');
}

export function assertBranchAccess(user: AuthenticatedUser, branchId: string | null | undefined): void {
  if (!branchId) return;
  if (isSuperAdmin(user)) return;
  if (!Array.isArray(user.branchIds) || !user.branchIds.includes(branchId)) {
    throw new ForbiddenException('No tienes autorización para operar en esta sucursal');
  }
}
