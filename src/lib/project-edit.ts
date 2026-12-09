import type { Role } from '@prisma/client';

/** Who can be on a project team or lead it. */
export const PROJECT_TEAM_ROLES: Role[] = ['DEVELOPER', 'SUPER_ADMIN', 'SALES', 'MARKETING'];

export const LEAD_LABEL = 'Tech Lead';
const MEMBER_LABEL = 'Developer';

/**
 * Work out the membership changes for a saved team. The lead is always a
 * member; people who stay keep their row, so only what differs is written.
 */
export function planTeam(
  current: Array<{ userId: string; roleLabel: string }>,
  memberIds: string[],
  leadId: string | null
) {
  const wanted = new Set(memberIds);
  if (leadId) wanted.add(leadId);
  const labelFor = (userId: string, previous?: string) =>
    userId === leadId ? LEAD_LABEL : previous && previous !== LEAD_LABEL ? previous : MEMBER_LABEL;

  const existing = new Map(current.map((m) => [m.userId, m.roleLabel]));

  return {
    remove: current.filter((m) => !wanted.has(m.userId)).map((m) => m.userId),
    add: [...wanted]
      .filter((id) => !existing.has(id))
      .map((userId) => ({ userId, roleLabel: labelFor(userId) })),
    relabel: [...wanted]
      .filter((id) => existing.has(id) && labelFor(id, existing.get(id)) !== existing.get(id))
      .map((userId) => ({ userId, roleLabel: labelFor(userId, existing.get(userId)) })),
  };
}
