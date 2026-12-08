import type { Role } from '@prisma/client';
import { ROLE_PERMISSIONS, type Permission, type Resource } from './rbac';

/**
 * Modules a Super Admin can switch on or off per role in the admin panel.
 *
 * Switching off a module a role has by default removes every permission on
 * its resources. Switching on a module a role does not have by default gives
 * it the module's `grant` set. Both are applied inside `can()` (the first
 * through `disabled`, the second through `grants`), so pages and server
 * actions both enforce them, and `scopeFilter` still limits which records a
 * granted role sees.
 */
export interface Module {
  key: string;
  label: string;
  resources: Resource[];
  /** What a role gets when this module is switched on for it as an extra. */
  grant: Permission[];
}

export const MODULES: Module[] = [
  {
    key: 'leads', label: 'Leads & follow-ups', resources: ['lead', 'followup'],
    // Work leads and log follow-ups; reassigning and deleting stay with Sales and the admin.
    grant: ['lead:read', 'lead:create', 'lead:update', 'lead:comment', 'followup:read', 'followup:create', 'followup:update'],
  },
  { key: 'clients', label: 'Clients', resources: ['client'], grant: ['client:read'] },
  {
    key: 'proposals', label: 'Proposals & scope of work', resources: ['sow'],
    // Write one for the admin to review, as Sales and Developers do.
    grant: ['sow:read', 'sow:create'],
  },
  {
    key: 'projects', label: 'Projects & daily logs', resources: ['project', 'milestone', 'progresslog', 'issue'],
    // As a developer: the projects they are a member of.
    grant: [
      'project:read', 'project:update', 'milestone:read', 'milestone:update',
      'progresslog:read', 'progresslog:create', 'progresslog:update',
      'issue:read', 'issue:create', 'issue:update',
    ],
  },
  { key: 'tasks', label: 'To-do', resources: ['task'], grant: ['task:read', 'task:create', 'task:update', 'task:delete'] },
  {
    key: 'invoices', label: 'Invoices & payments', resources: ['invoice', 'payment'],
    // Approving an invoice stays with Accounts and the admin.
    grant: [
      'invoice:read', 'invoice:create', 'invoice:update', 'invoice:send',
      'payment:read', 'payment:create', 'payment:update',
    ],
  },
  {
    key: 'expenses', label: 'Expenses', resources: ['expense'],
    // See and record expenses; approving them stays with the admin.
    grant: ['expense:read', 'expense:create'],
  },
  {
    key: 'marketing', label: 'Marketing', resources: ['brand', 'campaign'],
    // Their own brands and campaigns, as Marketing has.
    grant: ['brand:read', 'brand:create', 'brand:update', 'campaign:read', 'campaign:create', 'campaign:update'],
  },
  { key: 'vault', label: 'Vault', resources: ['credential'], grant: ['credential:read'] },
  { key: 'attendance', label: 'Attendance', resources: ['attendance'], grant: ['attendance:read', 'attendance:create'] },
  { key: 'leave', label: 'Leave', resources: ['leave'], grant: ['leave:read', 'leave:create'] },
  {
    key: 'timesheet', label: 'Timesheet', resources: ['timesheet'],
    grant: ['timesheet:read', 'timesheet:create', 'timesheet:update', 'timesheet:delete'],
  },
];

/** Roles the admin panel lists. The Super Admin always has everything. */
export const PANEL_ROLES: Role[] = ['SALES', 'DEVELOPER', 'MARKETING', 'ACCOUNTS'];

/** Does this role have any permission in the module by default? */
export function roleHasModule(role: Role, module: Module): boolean {
  const perms = ROLE_PERMISSIONS[role] ?? [];
  return perms.some((p) => p !== '*' && module.resources.includes(p.split(':')[0] as Resource));
}

export function moduleByKey(key: string): Module | undefined {
  return MODULES.find((m) => m.key === key);
}

/**
 * Turns the admin panel's saved switches for one role into what `can()` uses:
 * resources switched off, and permissions switched on as extras. A saved
 * switch that matches the default changes nothing.
 */
export function moduleAccessFor(
  role: Role,
  rows: Array<{ module: string; enabled: boolean }>
): { disabled: string[]; extra: string[] } {
  const disabled: string[] = [];
  const extra: string[] = [];
  for (const row of rows) {
    const mod = moduleByKey(row.module);
    if (!mod) continue;
    const byDefault = roleHasModule(role, mod);
    if (byDefault && !row.enabled) disabled.push(...mod.resources);
    if (!byDefault && row.enabled) extra.push(...mod.grant);
  }
  return { disabled, extra };
}
