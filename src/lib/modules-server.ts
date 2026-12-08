import type { Role } from '@prisma/client';
import { prisma } from './db';
import { moduleAccessFor } from './modules';

/**
 * The admin panel's switches for this role: resources switched off, and
 * permissions switched on beyond the role's defaults.
 */
export async function moduleAccess(role: Role): Promise<{ disabled: string[]; extra: string[] }> {
  const rows = await prisma.roleModuleAccess.findMany({
    where: { role },
    select: { module: true, enabled: true },
  });
  return moduleAccessFor(role, rows);
}
