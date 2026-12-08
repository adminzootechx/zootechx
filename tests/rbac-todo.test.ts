import { describe, expect, it } from 'vitest';
import type { Role } from '@prisma/client';
import { assignableRoles, can, scopeFilter } from '@/lib/rbac';

const actor = (role: Role) => ({ id: `u-${role}`, role, grants: [] as string[], clientId: null });

describe('to-dos are private to each person', () => {
  // Every staff role below admin must see only the tasks assigned to them.
  // Sales once fell through to "no filter" and saw the whole company's list.
  for (const role of ['SALES', 'DEVELOPER', 'MARKETING'] as const) {
    it(`scopes ${role} to their own tasks`, () => {
      expect(scopeFilter(actor(role), 'task')).toEqual({ assigneeId: `u-${role}` });
    });

    it(`lets ${role} write and delete their own to-dos, but not assign them`, () => {
      expect(can(actor(role), 'task', 'create')).toBe(true);
      expect(can(actor(role), 'task', 'delete')).toBe(true);
      expect(can(actor(role), 'task', 'assign')).toBe(false);
    });
  }

  it(`lets the Super Admin see and assign everyone's`, () => {
    expect(scopeFilter(actor('SUPER_ADMIN'), 'task')).toEqual({});
    expect(can(actor('SUPER_ADMIN'), 'task', 'assign')).toBe(true);
  });
});

describe('editing and removing team members', () => {
  it('lets only the Super Admin remove people', () => {
    expect(can(actor('SUPER_ADMIN'), 'user', 'delete')).toBe(true);
    expect(can(actor('SUB_ADMIN'), 'user', 'delete')).toBe(false);
  });

  it('never lets a Sub admin hand out, or reach, an admin role', () => {
    const allowed = assignableRoles('SUB_ADMIN');
    expect(allowed).not.toContain('SUPER_ADMIN');
    expect(allowed).not.toContain('SUB_ADMIN');
  });

  it('gives staff no say over the team at all', () => {
    for (const role of ['SALES', 'DEVELOPER', 'MARKETING'] as const) {
      expect(can(actor(role), 'user', 'update')).toBe(false);
      expect(can(actor(role), 'user', 'delete')).toBe(false);
      expect(assignableRoles(role)).toEqual([]);
    }
  });
});
