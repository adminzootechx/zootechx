import { describe, it, expect } from 'vitest';
import type { Role } from '@prisma/client';
import { can, scopeFilter } from '@/lib/rbac';
import { MODULES, PANEL_ROLES, roleHasModule, moduleByKey, moduleAccessFor } from '@/lib/modules';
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

  it('know which modules a role has by default', () => {
    expect(PANEL_ROLES).not.toContain('SUPER_ADMIN');
    expect(roleHasModule('ACCOUNTS', moduleByKey('invoices')!)).toBe(true);
    expect(roleHasModule('ACCOUNTS', moduleByKey('leads')!)).toBe(false);
    expect(roleHasModule('SALES', moduleByKey('invoices')!)).toBe(false);
    expect(MODULES.every((m) => m.resources.length > 0)).toBe(true);
  });

  it('give each module a grant that stays inside its own resources', () => {
    for (const m of MODULES) {
      expect(m.grant.length, m.key).toBeGreaterThan(0);
      for (const p of m.grant) expect(m.resources, `${m.key}: ${p}`).toContain(p.split(':')[0]);
    }
  });

  it('never hand out approvals, deletes of leads, or reassigning through a grant', () => {
    const all = MODULES.flatMap((m) => m.grant);
    for (const p of ['invoice:approve', 'expense:approve', 'sow:approve', 'sow:send', 'lead:delete', 'lead:assign', 'credential:reveal']) {
      expect(all, p).not.toContain(p);
    }
  });
});

describe('admin panel extra access', () => {
  const withSwitches = (role: Role, rows: Array<{ module: string; enabled: boolean }>, id = 'u1') => {
    const { disabled, extra } = moduleAccessFor(role, rows);
    return { id, role, grants: extra, disabled, clientId: null };
  };

  it('turning on a module a role lacks gives it that module, on the server check', () => {
    expect(can(actor('SALES'), 'invoice', 'read')).toBe(false);
    const sales = withSwitches('SALES', [{ module: 'invoices', enabled: true }]);
    expect(can(sales, 'invoice', 'read')).toBe(true);
    expect(can(sales, 'invoice', 'create')).toBe(true);
    expect(can(sales, 'payment', 'create')).toBe(true);
    expect(can(sales, 'invoice', 'approve')).toBe(false);
    // Nothing outside the module.
    expect(can(sales, 'project', 'read')).toBe(false);
    expect(can(sales, 'expense', 'read')).toBe(false);
  });

  it('a saved switch that matches the default changes nothing', () => {
    expect(moduleAccessFor('SALES', [{ module: 'invoices', enabled: false }])).toEqual({ disabled: [], extra: [] });
    expect(moduleAccessFor('DEVELOPER', [{ module: 'projects', enabled: true }])).toEqual({ disabled: [], extra: [] });
  });

  it('turning off a default module still takes it away', () => {
    const dev = withSwitches('DEVELOPER', [{ module: 'projects', enabled: false }]);
    expect(can(dev, 'project', 'read')).toBe(false);
  });

  it('ignores modules it does not know', () => {
    expect(moduleAccessFor('SALES', [{ module: 'nonsense', enabled: true }])).toEqual({ disabled: [], extra: [] });
  });

  it('a granted role still sees only its own records', () => {
    const acc = withSwitches('ACCOUNTS', [
      { module: 'projects', enabled: true },
      { module: 'proposals', enabled: true },
      { module: 'marketing', enabled: true },
    ], 'me');
    expect(can(acc, 'project', 'read')).toBe(true);
    expect(scopeFilter(acc, 'project')).toEqual({ members: { some: { userId: 'me' } } });
    expect(scopeFilter(acc, 'progresslog')).toEqual({ authorId: 'me' });
    expect(scopeFilter(acc, 'sow')).toEqual({ createdById: 'me' });
    expect(scopeFilter(acc, 'brand')).toEqual({ ownerId: 'me' });
    const sales = withSwitches('SALES', [{ module: 'projects', enabled: true }], 'me');
    expect(scopeFilter(sales, 'project')).toEqual({ members: { some: { userId: 'me' } } });
  });

  it('leaves default scopes as they were', () => {
    expect(scopeFilter(actor('DEVELOPER', 'me'), 'project')).toEqual({ members: { some: { userId: 'me' } } });
    expect(scopeFilter(actor('DEVELOPER', 'me'), 'sow')).toEqual({ createdById: 'me' });
    expect(scopeFilter(actor('MARKETING', 'me'), 'brand')).toEqual({ ownerId: 'me' });
    expect(scopeFilter(actor('SALES', 'me'), 'lead')).toEqual({ ownerId: 'me' });
    expect(scopeFilter(actor('SALES', 'me'), 'sow')).toEqual({ OR: [{ createdById: 'me' }, { lead: { ownerId: 'me' } }] });
    for (const role of ['SALES', 'DEVELOPER', 'MARKETING', 'ACCOUNTS'] as Role[]) {
      expect(scopeFilter(actor(role, 'me'), 'task'), role).toEqual({ assigneeId: 'me' });
    }
    expect(scopeFilter(actor('SUPER_ADMIN'), 'project')).toEqual({});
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
