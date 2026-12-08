import type { Prisma } from '@prisma/client';
import { requestContext, requirePermission, AuthorizationError } from '@/lib/session';
import type { Action, Resource } from '@/lib/rbac';

/** Portal accounts are not employees, whatever they have been granted. */
export const staffOnly = { notIn: ['CLIENT', 'SUB_ADMIN'] } satisfies Prisma.EnumRoleFilter;

export async function requireContextUser(resource: Resource, action: Action) {
  const user = await requirePermission(resource, action);
  if (user.role === 'CLIENT') {
    throw new AuthorizationError('Attendance and leave are for team members.');
  }
  const { ip, userAgent } = await requestContext();
  return { user, ip, userAgent };
}
