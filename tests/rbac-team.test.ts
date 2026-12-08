import { describe, it, expect } from 'vitest';
import type { Role } from '@prisma/client';
import { assignableRoles, can, canManageAccount } from '@/lib/rbac';
import { userSchema } from '@/lib/validators';

/**
 * Creating an account is the most privileged thing in the app after the vault:
 * the role decides what someone can read for as long as the account exists.
 * The rule that matters is not who can add people — it is who they can add.
 */
const STAFF: Role[] = ['SUPER_ADMIN', 'SALES', 'DEVELOPER', 'MARKETING', 'ACCOUNTS'];

describe('who may add a team member', () => {
  it('is the Super Admin and nobody else', () => {
    const actor = (role: Role) => ({ id: 'u1', role, grants: [] as string[] });
    expect(can(actor('SUPER_ADMIN'), 'user', 'create')).toBe(true);
    for (const role of ['SUB_ADMIN', 'SALES', 'DEVELOPER', 'MARKETING', 'ACCOUNTS', 'CLIENT'] as Role[]) {
      expect(can(actor(role), 'user', 'create'), role).toBe(false);
    }
  });

  it('lets a Super admin hand out every active role, and no retired one', () => {
    expect(assignableRoles('SUPER_ADMIN')).toEqual([
      'SUPER_ADMIN', 'SALES', 'DEVELOPER', 'MARKETING', 'ACCOUNTS',
    ]);
  });

  it('gives every other role nothing to hand out', () => {
    for (const role of ['SUB_ADMIN', 'SALES', 'DEVELOPER', 'MARKETING', 'ACCOUNTS', 'CLIENT'] as Role[]) {
      expect(assignableRoles(role), role).toEqual([]);
    }
  });

  it('lets the Super Admin manage an account left on a retired role', () => {
    expect(canManageAccount('SUPER_ADMIN', 'SUB_ADMIN')).toBe(true);
    expect(canManageAccount('SUPER_ADMIN', 'CLIENT')).toBe(true);
    expect(canManageAccount('SALES', 'DEVELOPER')).toBe(false);
  });
});

describe('the new member form', () => {
  // No password: the server makes one and emails it to the new member.
  const base = {
    name: 'Divya Nair',
    email: 'divya@zootechx.com',
    role: 'SALES' as const,
  };

  it('accepts a staff account', () => {
    const parsed = userSchema.parse(base);
    expect(parsed.status).toBe('ACTIVE');
    expect(parsed.role).toBe('SALES');
  });

  it('refuses an address nobody could sign in with', () => {
    for (const email of ['', 'nope', 'no@domain', 'a b@c.com']) {
      expect(userSchema.safeParse({ ...base, email }).success, email).toBe(false);
    }
  });

  it('refuses the retired roles', () => {
    for (const role of ['SUB_ADMIN', 'CLIENT']) {
      expect(userSchema.safeParse({ ...base, role }).success, role).toBe(false);
    }
  });

  it('accepts every active role', () => {
    for (const role of STAFF) {
      expect(userSchema.safeParse({ ...base, role }).success, role).toBe(true);
    }
  });
});
