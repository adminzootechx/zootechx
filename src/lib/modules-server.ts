import type { Role } from '@prisma/client';
import { prisma } from './db';
import { moduleByKey } from './modules';

/** Resources whose module a Super Admin has switched off for this role. */
export async function disabledResources(role: Role): Promise<string[]> {
  const rows = await prisma.roleModuleAccess.findMany({
    where: { role, enabled: false },
    select: { module: true },
  });
  return rows.flatMap((r) => moduleByKey(r.module)?.resources ?? []);
}
