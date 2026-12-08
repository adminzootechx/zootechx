import { prisma } from '@/lib/db';
import { can } from '@/lib/rbac';
import { TODO_TEAMS, type TodoTeam } from '@/lib/todo';
import { moduleAccessFor } from '@/lib/modules';

/**
 * People an admin may put a to-do on, for one section: active staff who can
 * open that section's list. Assigning a Software to-do to someone who cannot
 * see Software would file it where its owner never looks.
 *
 * Kept out of the actions file on purpose — everything exported from a
 * 'use server' module is callable from the browser, and this is the staff list.
 */
export async function eligibleAssignees(team: TodoTeam): Promise<Array<{ id: string; name: string }>> {
  const [resource, action] = TODO_TEAMS[team].permission;
  const users = await prisma.user.findMany({
    where: { deletedAt: null, status: 'ACTIVE', role: { not: 'CLIENT' } },
    select: {
      id: true, name: true, role: true,
      grants: {
        where: { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
        select: { resource: true, action: true, resourceId: true },
      },
    },
    orderBy: { name: 'asc' },
  });

  // The admin panel's switches, so a module switched off (or on) for a role counts here too.
  const switches = await prisma.roleModuleAccess.findMany({ select: { role: true, module: true, enabled: true } });

  return users
    .filter((u) => {
      const access = u.role === 'SUPER_ADMIN'
        ? { disabled: [], extra: [] }
        : moduleAccessFor(u.role, switches.filter((s) => s.role === u.role));
      return can({
        role: u.role,
        // Same shape getCurrentUser builds, so an extra grant counts here too.
        grants: [
          ...u.grants.map((g) =>
            g.resourceId ? `${g.resource}:${g.action}:${g.resourceId}` : `${g.resource}:${g.action}`),
          ...access.extra,
        ],
        disabled: access.disabled,
      }, resource, action);
    })
    .map(({ id, name }) => ({ id, name }));
}
