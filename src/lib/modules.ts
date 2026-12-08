import type { Role } from '@prisma/client';
import { ROLE_PERMISSIONS, type Resource } from './rbac';

/**
 * Modules a Super Admin can switch on or off per role in the admin panel.
 *
 * A switch can only take away access a role has by default; it never grants
 * more. Switching a module off removes every permission on its resources, and
 * the check runs inside `can()`, so pages and server actions both refuse.
 */
export interface Module {
  key: string;
  label: string;
  resources: Resource[];
}

export const MODULES: Module[] = [
  { key: 'leads', label: 'Leads & follow-ups', resources: ['lead', 'followup'] },
  { key: 'clients', label: 'Clients', resources: ['client'] },
  { key: 'proposals', label: 'Proposals & scope of work', resources: ['sow'] },
  { key: 'projects', label: 'Projects & daily logs', resources: ['project', 'milestone', 'progresslog', 'issue'] },
  { key: 'tasks', label: 'To-do', resources: ['task'] },
  { key: 'invoices', label: 'Invoices & payments', resources: ['invoice', 'payment'] },
  { key: 'expenses', label: 'Expenses', resources: ['expense'] },
  { key: 'marketing', label: 'Marketing', resources: ['brand', 'campaign'] },
  { key: 'vault', label: 'Vault', resources: ['credential'] },
  { key: 'attendance', label: 'Attendance', resources: ['attendance'] },
  { key: 'leave', label: 'Leave', resources: ['leave'] },
  { key: 'timesheet', label: 'Timesheet', resources: ['timesheet'] },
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
