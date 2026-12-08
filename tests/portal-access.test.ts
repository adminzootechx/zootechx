import { describe, it, expect } from 'vitest';
import type { Role } from '@prisma/client';
import { can, scopeFilter } from '@/lib/rbac';

/**
 * The client portal and the Sub Admin role were retired. Accounts left on
 * either role cannot sign in (auth.ts, session.ts), and as a second layer the
 * roles grant nothing and see nothing.
 */
const retired = (role: Role) => ({ id: 'r1', role, clientId: 'client-1', grants: [] as string[] });

describe('a retired role', () => {
  for (const role of ['CLIENT', 'SUB_ADMIN'] as Role[]) {
    it(`${role} holds no permission at all`, () => {
      for (const resource of ['invoice', 'sow', 'project', 'lead', 'credential', 'user', 'audit'] as const) {
        expect(can(retired(role), resource, 'read'), resource).toBe(false);
      }
    });

    it(`${role} is scoped to nothing`, () => {
      expect(scopeFilter(retired(role), 'invoice')).toEqual({ id: '__no_access__' });
    });
  }

  it('leaves the Super Admin unfiltered', () => {
    const admin = { id: 'u1', role: 'SUPER_ADMIN' as Role, clientId: null, grants: [] as string[] };
    expect(scopeFilter(admin, 'invoice')).toEqual({});
    expect(scopeFilter(admin, 'sow')).toEqual({});
  });
});
