import type { Role } from '@prisma/client';

/**
 * Role-based access control.
 *
 * Permissions are strings of the form "<resource>:<action>". The matrix below
 * is the single source of truth — UI navigation, server actions, and route
 * middleware all read from it, so a permission can never be enforced in one
 * place and forgotten in another.
 *
 * Per-record exceptions (e.g. one developer granted one production API key)
 * live in the PermissionGrant table and are layered on top by `can()`.
 */

export const RESOURCES = [
  'dashboard', 'lead', 'client', 'followup', 'sow', 'project',
  'milestone', 'progresslog', 'issue', 'task', 'invoice', 'payment', 'expense',
  'credential', 'brand', 'campaign', 'user', 'audit', 'settings',
  'portal', 'notification', 'report', 'attendance', 'leave', 'timesheet',
] as const;

export type Resource = (typeof RESOURCES)[number];
export type Action =
  | 'read' | 'create' | 'update' | 'delete'
  | 'approve' | 'reveal' | 'send' | 'assign'
  /** Add to a record's timeline without being able to change the record. */
  | 'comment';
export type Permission = `${Resource}:${Action}` | '*';

const ALL: Permission[] = ['*'];

/**
 * `own` scopes a permission to records the user owns or is assigned to.
 * Enforced by the scope helpers at the bottom of this file.
 */
export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  SUPER_ADMIN: ALL,

  /** Retired role. Accounts that held it were deactivated; it grants nothing. */
  SUB_ADMIN: [],

  SALES: [
    // Their own attendance and leave only.
    'attendance:read', 'attendance:create', 'leave:read', 'leave:create',
    'dashboard:read',
    'lead:read', 'lead:create', 'lead:update', 'lead:delete', 'lead:comment',
    'client:read', 'client:create', 'client:update',
    'followup:read', 'followup:create', 'followup:update',
    // Writes a scope of work for the admin to review; only the admin edits,
    // accepts, rejects or sends one.
    'sow:read', 'sow:create',
    // Invoices and projects belong to admins (and Accounts, for invoices).
    'task:read', 'task:create', 'task:update', 'task:delete',
    'credential:read',
    'timesheet:read', 'timesheet:create', 'timesheet:update', 'timesheet:delete',
    'notification:read', 'notification:update',
  ],

  DEVELOPER: [
    // Their own attendance and leave only.
    'attendance:read', 'attendance:create', 'leave:read', 'leave:create',
    'dashboard:read',
    'project:read', 'project:update',
    'milestone:read', 'milestone:update',
    'progresslog:read', 'progresslog:create', 'progresslog:update',
    'issue:read', 'issue:create', 'issue:update',
    'task:read', 'task:create', 'task:update', 'task:delete',
    // Writes scopes of work for the admin to review.
    'sow:read', 'sow:create',
    // Names only. Seeing a secret takes a per-record grant from a Super Admin.
    'credential:read',
    'client:read',
    'timesheet:read', 'timesheet:create', 'timesheet:update', 'timesheet:delete',
    'notification:read', 'notification:update',
  ],

  MARKETING: [
    // Their own attendance and leave only.
    'attendance:read', 'attendance:create', 'leave:read', 'leave:create',
    'dashboard:read',
    'brand:read', 'brand:create', 'brand:update',
    'campaign:read', 'campaign:create', 'campaign:update',
    'lead:read', 'lead:create', 'lead:comment',
    'client:read',
    'task:read', 'task:create', 'task:update', 'task:delete',
    'credential:read',
    'timesheet:read', 'timesheet:create', 'timesheet:update', 'timesheet:delete',
    'notification:read', 'notification:update',
  ],

  /** Invoices only, plus the personal pages every member of staff has. */
  ACCOUNTS: [
    'attendance:read', 'attendance:create', 'leave:read', 'leave:create',
    'invoice:read', 'invoice:create', 'invoice:update', 'invoice:send', 'invoice:approve',
    'payment:read', 'payment:create', 'payment:update',
    // Picking who an invoice is for.
    'client:read',
    'task:read', 'task:create', 'task:update', 'task:delete',
    'credential:read',
    'timesheet:read', 'timesheet:create', 'timesheet:update', 'timesheet:delete',
    'notification:read', 'notification:update',
  ],

  /** The client portal was removed. Client accounts were deactivated. */
  CLIENT: [],
};

/**
 * Which roles a given role may hand out when creating an account.
 *
 * Only a Super Admin manages the team. Sub Admin and Client are retired roles:
 * nobody can be given them any more.
 *
 * Lives here rather than beside the action because a 'use server' module may
 * only export async functions, and the Team page needs this synchronously to
 * build its role picker.
 */
export function assignableRoles(actorRole: Role): Role[] {
  if (actorRole === 'SUPER_ADMIN') {
    return ['SUPER_ADMIN', 'SALES', 'DEVELOPER', 'MARKETING', 'ACCOUNTS'];
  }
  return [];
}

/**
 * May this role edit, suspend or remove an account holding `target`?
 * The Super Admin also manages accounts left on a retired role.
 */
export function canManageAccount(actorRole: Role, target: Role): boolean {
  if (actorRole === 'SUPER_ADMIN') return true;
  return assignableRoles(actorRole).includes(target);
}

/** Roles that can still be held by an active account. */
export const ACTIVE_ROLES: Role[] = ['SUPER_ADMIN', 'SALES', 'DEVELOPER', 'MARKETING', 'ACCOUNTS'];

/**
 * Permissions a role may hold only for records it owns/is assigned to.
 * Everything else in ROLE_PERMISSIONS is org-wide for that role.
 */
export const OWN_SCOPED: Partial<Record<Role, Permission[]>> = {
  SALES: ['lead:read', 'lead:update', 'lead:delete', 'lead:comment', 'followup:read', 'followup:update'],
  DEVELOPER: ['project:read', 'project:update', 'milestone:update', 'progresslog:update', 'task:update'],
  MARKETING: ['brand:update', 'campaign:update'],
};

export interface Actor {
  id: string;
  role: Role;
  clientId?: string | null;
  /** Extra grants loaded from PermissionGrant, as "resource:action" or "resource:action:id". */
  grants?: string[];
  /** Resources a Super Admin has switched off for this role in the admin panel. */
  disabled?: string[];
}

/** Does this actor hold the permission at all (ignoring record ownership)? */
export function hasPermission(
  actor: Pick<Actor, 'role' | 'grants' | 'disabled'>,
  permission: Permission
): boolean {
  if (actor.role !== 'SUPER_ADMIN' && actor.disabled?.length && permission !== '*') {
    const resource = permission.split(':')[0];
    if (actor.disabled.includes(resource)) return false;
  }
  const rolePerms = ROLE_PERMISSIONS[actor.role] ?? [];
  if (rolePerms.includes('*')) return true;
  if (rolePerms.includes(permission)) return true;
  return (actor.grants ?? []).some((g) => g === permission || g.startsWith(`${permission}:`));
}

export function can(actor: Pick<Actor, 'role' | 'grants' | 'disabled'>, resource: Resource, action: Action): boolean {
  return hasPermission(actor, `${resource}:${action}` as Permission);
}

/** Explicit per-record grant, e.g. credential:reveal:<credentialId>. */
export function hasRecordGrant(
  actor: Pick<Actor, 'grants'>,
  resource: Resource,
  action: Action,
  recordId: string
): boolean {
  return (actor.grants ?? []).includes(`${resource}:${action}:${recordId}`);
}

/** Staff who see the vault list but need a grant for each secret they open. */
export const VAULT_GRANTABLE_ROLES: Role[] = ['SALES', 'DEVELOPER', 'MARKETING', 'ACCOUNTS'];

/**
 * May this person see this one secret?
 *
 * Not `can(actor, 'credential', 'reveal')`: that answers true for anyone holding
 * a grant on *any* record, which would turn access to one secret into access to
 * all of them.
 */
export function canRevealCredential(
  actor: Pick<Actor, 'role' | 'grants' | 'disabled'>,
  credentialId: string
): boolean {
  if (!can(actor, 'credential', 'read')) return false;
  if (hasPermission({ role: actor.role }, 'credential:reveal')) return true;
  return hasRecordGrant(actor, 'credential', 'reveal', credentialId);
}

/** True when the role may only touch its own records for this permission. */
export function isOwnScoped(role: Role, resource: Resource, action: Action): boolean {
  if (role === 'SUPER_ADMIN') return false;
  return (OWN_SCOPED[role] ?? []).includes(`${resource}:${action}` as Permission);
}

/**
 * Prisma `where` fragment that restricts a query to what the actor may see.
 * Used by every list endpoint so scoping is impossible to forget.
 */
export function scopeFilter(actor: Actor, resource: Resource): Record<string, unknown> {
  if (actor.role === 'SUPER_ADMIN') return {};
  // Retired roles see nothing.
  if (actor.role === 'SUB_ADMIN' || actor.role === 'CLIENT') return { id: '__no_access__' };
  // Attendance, leave and timesheets are personal: staff see their own only.
  if (resource === 'attendance' || resource === 'leave' || resource === 'timesheet') {
    return { userId: actor.id };
  }

  switch (actor.role) {
    case 'SALES':
      if (resource === 'lead') return { ownerId: actor.id };
      // Scopes of work go to the admin, not round the team: their own, and
      // those for leads they own.
      if (resource === 'sow') return { OR: [{ createdById: actor.id }, { lead: { ownerId: actor.id } }] };
      if (resource === 'followup') return { assigneeId: actor.id };
      // Missing until the to-do lists made tasks private: without it a Sales
      // user saw every task in the company on "My tasks", admins' included.
      if (resource === 'task') return { assigneeId: actor.id };
      return {};

    case 'DEVELOPER':
      if (resource === 'project') return { members: { some: { userId: actor.id } } };
      if (resource === 'task') return { assigneeId: actor.id };
      if (resource === 'progresslog') return { authorId: actor.id };
      if (resource === 'sow') return { createdById: actor.id };
      if (resource === 'issue') return { project: { members: { some: { userId: actor.id } } } };
      return {};

    case 'MARKETING':
      if (resource === 'brand') return { ownerId: actor.id };
      if (resource === 'campaign') return { brand: { ownerId: actor.id } };
      if (resource === 'task') return { assigneeId: actor.id };
      return {};

    case 'ACCOUNTS':
      if (resource === 'task') return { assigneeId: actor.id };
      return {};

    default:
      return {};
  }
}

export const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: 'Super Admin',
  SUB_ADMIN: 'Sub Admin (retired)',
  SALES: 'Sales',
  DEVELOPER: 'Developer',
  MARKETING: 'Digital Marketing',
  ACCOUNTS: 'Accounts',
  CLIENT: 'Client (retired)',
};

/** Landing page per role after login. */
export const ROLE_HOME: Record<Role, string> = {
  SUPER_ADMIN: '/dashboard',
  SUB_ADMIN: '/dashboard',
  SALES: '/dashboard',
  DEVELOPER: '/dashboard',
  MARKETING: '/dashboard',
  ACCOUNTS: '/invoices',
  CLIENT: '/login',
};
