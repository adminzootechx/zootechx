import { describe, it, expect } from 'vitest';
import type { Role } from '@prisma/client';
import { can, scopeFilter } from '@/lib/rbac';
import { MODULES, PANEL_ROLES, roleHasModule, moduleByKey } from '@/lib/modules';
import { LEAD_STAGES } from '@/lib/lead-stages';
import { leadBaseSchema } from '@/lib/validators';

const actor = (role: Role, id = 'u1', disabled: string[] = []) =>
  ({ id, role, grants: [] as string[], disabled, clientId: null });

describe('Sales', () => {
  it('no longer reaches invoices, payments or projects', () => {
    for (const [r, a] of [['invoice', 'read'], ['invoice', 'create'], ['payment', 'read'], ['project', 'read']] as const) {
      expect(can(actor('SALES'), r, a), `${r}:${a}`).toBe(false);
    }
  });

  it('may write a scope of work, but not edit, send or approve one', () => {
    expect(can(actor('SALES'), 'sow', 'create')).toBe(true);
    for (const a of ['update', 'send', 'approve'] as const) expect(can(actor('SALES'), 'sow', a), a).toBe(false);
  });
});

describe('Accounts', () => {
  it('works invoices and payments', () => {
    for (const a of ['read', 'create', 'update', 'send'] as const) expect(can(actor('ACCOUNTS'), 'invoice', a), a).toBe(true);
    expect(can(actor('ACCOUNTS'), 'payment', 'create')).toBe(true);
  });

  it('reaches nothing else of the business', () => {
    for (const r of ['lead', 'project', 'sow', 'expense', 'user', 'settings', 'audit', 'dashboard'] as const) {
      expect(can(actor('ACCOUNTS'), r, 'read'), r).toBe(false);
    }
  });
});

describe('scope of work review', () => {
  it('only the Super Admin edits, sends or accepts one', () => {
    for (const a of ['update', 'send', 'approve'] as const) {
      expect(can(actor('SUPER_ADMIN'), 'sow', a), a).toBe(true);
      expect(can(actor('DEVELOPER'), 'sow', a), a).toBe(false);
    }
  });

  it('a Developer writes them and sees only their own', () => {
    expect(can(actor('DEVELOPER'), 'sow', 'create')).toBe(true);
    expect(scopeFilter(actor('DEVELOPER', 'dev-1'), 'sow')).toEqual({ createdById: 'dev-1' });
  });

  it('Sales see their own and those for leads they own', () => {
    expect(scopeFilter(actor('SALES', 's-1'), 'sow'))
      .toEqual({ OR: [{ createdById: 's-1' }, { lead: { ownerId: 's-1' } }] });
  });
});

describe('admin panel module switches', () => {
  it('turn a module off on the server for that role', () => {
    expect(can(actor('DEVELOPER'), 'project', 'read')).toBe(true);
    const off = moduleByKey('projects')!.resources;
    expect(can(actor('DEVELOPER', 'u1', off), 'project', 'read')).toBe(false);
    expect(can(actor('DEVELOPER', 'u1', off), 'milestone', 'update')).toBe(false);
    // Other modules are untouched.
    expect(can(actor('DEVELOPER', 'u1', off), 'task', 'read')).toBe(true);
  });

  it('never apply to the Super Admin', () => {
    expect(can(actor('SUPER_ADMIN', 'u1', ['invoice']), 'invoice', 'read')).toBe(true);
  });

  it('list only modules a role has by default', () => {
    expect(PANEL_ROLES).not.toContain('SUPER_ADMIN');
    expect(roleHasModule('ACCOUNTS', moduleByKey('invoices')!)).toBe(true);
    expect(roleHasModule('ACCOUNTS', moduleByKey('leads')!)).toBe(false);
    expect(roleHasModule('SALES', moduleByKey('invoices')!)).toBe(false);
    expect(MODULES.every((m) => m.resources.length > 0)).toBe(true);
  });
});

describe('timesheet', () => {
  it('is for every staff role, each seeing their own', () => {
    for (const role of ['SALES', 'DEVELOPER', 'MARKETING', 'ACCOUNTS'] as Role[]) {
      expect(can(actor(role), 'timesheet', 'create'), role).toBe(true);
      expect(scopeFilter(actor(role, 'me'), 'timesheet'), role).toEqual({ userId: 'me' });
    }
    expect(scopeFilter(actor('SUPER_ADMIN'), 'timesheet')).toEqual({});
  });
});

describe('lead stages', () => {
  it('are New, Contacted and Negotiation only', () => {
    expect([...LEAD_STAGES]).toEqual(['NEW', 'CONTACTED', 'NEGOTIATION']);
    const base = { name: 'Test lead', email: 'a@b.com' };
    for (const status of LEAD_STAGES) expect(leadBaseSchema.safeParse({ ...base, status }).success, status).toBe(true);
    for (const status of ['QUALIFIED', 'PROPOSAL_SENT', 'WON', 'LOST', 'DORMANT']) {
      expect(leadBaseSchema.safeParse({ ...base, status }).success, status).toBe(false);
    }
  });
});
