import { AdminRoleCode } from '@prisma/client';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';

/**
 * A POS_CASHIER without `pos.register` may only see and return own sales.
 * SUPER_ADMIN and users with `pos.register` see all.
 */
export function seesOnlyOwnSales(user: AuthenticatedUser): boolean {
  if (user.roles.includes(AdminRoleCode.SUPER_ADMIN)) return false;
  if (user.permissions.includes('pos.register')) return false;
  return user.roles.includes(AdminRoleCode.POS_CASHIER);
}
