'use server';

import { randomBytes } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import type { Role } from '@prisma/client';
import { prisma } from '@/lib/db';
import { audit } from '@/lib/audit';
import { hashPassword } from '@/lib/auth';
import { notify } from '@/lib/notifications';
import { queueEmail, deliverMessage } from '@/lib/jobs/outbound';
import { requestContext, requirePermission } from '@/lib/session';
import { assignableRoles, canManageAccount } from '@/lib/rbac';
import { userSchema, updateTeamMemberSchema } from '@/lib/validators';
import type { ActionResult } from './billing';

/**
 * True when this user is the only Super admin still able to sign in. Losing
 * that account — to a suspension, a demotion or a removal — locks everyone out
 * of the vault, of settings and of this screen, with no way back in through
 * the app.
 */
async function isLastActiveSuperAdmin(userId: string): Promise<boolean> {
  const others = await prisma.user.count({
    where: { role: 'SUPER_ADMIN', status: 'ACTIVE', deletedAt: null, id: { not: userId } },
  });
  return others === 0;
}

/**
 * Team accounts.
 *
 * Adding a person is the most privileged thing in the app after the vault: a
 * role here decides what someone can read for as long as the account exists,
 * and nothing about it is reversible by the person it affects. So every path
 * out of this file is permission-checked, rank-checked and audited.
 */

function fail<T = unknown>(err: unknown): ActionResult<T> {
  return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' };
}

export async function createTeamMemberAction(
  raw: unknown
): Promise<ActionResult<{ id: string; name: string; email: string; role: Role; password: string; emailed: boolean }>> {
  try {
    const parsed = userSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        ok: false,
        error: 'Check the highlighted fields.',
        fieldErrors: parsed.error.flatten().fieldErrors,
      };
    }

    const actor = await requirePermission('user', 'create');
    const d = parsed.data;

    if (!assignableRoles(actor.role).includes(d.role)) {
      return {
        ok: false,
        error: `Your role (${actor.role}) cannot create a ${d.role} account.`,
        fieldErrors: { role: ['You cannot assign this role.'] },
      };
    }

    const email = d.email.trim().toLowerCase();

    // Includes soft-deleted rows: the email column is unique across all of
    // them, so a silent Prisma constraint error is the alternative.
    const existing = await prisma.user.findUnique({
      where: { email },
      select: { id: true, deletedAt: true },
    });
    if (existing && !existing.deletedAt) {
      return {
        ok: false,
        error: 'Someone already has that email address.',
        fieldErrors: { email: ['That email is already taken.'] },
      };
    }

    // Generated here and emailed to the new member, so it never has to be
    // passed on by hand. The admin also sees it once, in case the email fails.
    const password = generatePassword();

    const fields = {
      name: d.name.trim(),
      phone: d.phone?.trim() || null,
      role: d.role,
      clientId: null,
      passwordHash: await hashPassword(password),
      status: d.status,
    };

    // The email is unique across removed rows too, so adding someone back is a
    // restore of their old account — which keeps their history attached —
    // not a second account. Their old extra grants are dropped: they return
    // with exactly the role chosen now, not whatever they held before.
    const restoring = Boolean(existing?.deletedAt);
    const created = restoring
      ? await prisma.$transaction(async (tx) => {
          await tx.permissionGrant.deleteMany({ where: { userId: existing!.id } });
          return tx.user.update({
            where: { id: existing!.id },
            data: { ...fields, deletedAt: null, sudoUntil: null },
            select: { id: true, name: true, email: true, role: true },
          });
        })
      : await prisma.user.create({
          data: { ...fields, email },
          select: { id: true, name: true, email: true, role: true },
        });

    const { ip, userAgent } = await requestContext();
    await audit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: restoring ? 'user.restore' : 'user.create',
      entity: 'user',
      entityId: created.id,
      summary: restoring
        ? `Restored removed account ${created.email} as ${created.role}`
        : `Created ${created.role} account for ${created.email}`,
      ip,
      userAgent,
    });

    // Every Super admin learns that the roster changed, whoever did it.
    await notify({
      type: 'SYSTEM',
      title: 'New team account',
      body: `${actor.name} created a ${created.role} account for ${created.name}.`,
      linkUrl: '/team',
      roles: ['SUPER_ADMIN'],
    });

    const emailed = await emailStartingPassword(created, password);

    revalidatePath('/team');
    return { ok: true, data: { ...created, password, emailed } };
  } catch (err) {
    return fail(err);
  }
}

/** 12 characters from an alphabet without look-alikes (0/O, 1/l/I). */
function generatePassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  return Array.from(randomBytes(12), (b) => chars[b % chars.length]).join('');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * Emails a new member their sign-in details. Once sent, the stored copy of the
 * message has the password removed, so it does not sit in the database.
 * Returns whether the email went out.
 */
async function emailStartingPassword(
  user: { id: string; name: string; email: string },
  password: string
): Promise<boolean> {
  try {
    const base = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
    const message = await queueEmail({
      to: user.email,
      subject: 'Your ZootechX account',
      html: `
        <p>Hi ${escapeHtml(user.name.split(' ')[0])},</p>
        <p>An account has been made for you on ZootechX.</p>
        <p>Email: <strong>${escapeHtml(user.email)}</strong><br>
        Password: <strong style="font-family:monospace">${escapeHtml(password)}</strong></p>
        <p><a href="${base}/login">Sign in</a>, then change your password from your account page.</p>`,
      entity: 'user',
      entityId: user.id,
    });
    const sent = await deliverMessage(message.id);
    const after = await prisma.outboundMessage.findUnique({
      where: { id: message.id }, select: { status: true },
    });
    if (after?.status === 'SENT') {
      await prisma.outboundMessage.update({
        where: { id: message.id },
        data: { body: '<p>Sign-in details sent. The password has been removed from this copy.</p>' },
      });
      return true;
    }
    return sent;
  } catch {
    return false;
  }
}

/**
 * Suspend or restore an account.
 *
 * Suspended rather than deleted: the audit log, the leads they own and the
 * invoices they raised all point at this row, and deleting it would orphan
 * that history. `getCurrentUser` refuses a suspended user, so access stops at
 * their next request rather than at the end of their session.
 */
export async function setTeamMemberStatusAction(
  userId: string,
  status: 'ACTIVE' | 'SUSPENDED'
): Promise<ActionResult<{ id: string; status: string }>> {
  try {
    const actor = await requirePermission('user', 'update');

    if (userId === actor.id) {
      return { ok: false, error: 'You cannot suspend your own account.' };
    }

    const target = await prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { id: true, name: true, email: true, role: true },
    });
    if (!target) return { ok: false, error: 'That account no longer exists.' };

    if (!canManageAccount(actor.role, target.role)) {
      return { ok: false, error: `Your role (${actor.role}) cannot change a ${target.role} account.` };
    }

    if (target.role === 'SUPER_ADMIN' && status === 'SUSPENDED' && await isLastActiveSuperAdmin(target.id)) {
      return {
        ok: false,
        error: 'That is the only active Super admin. Promote someone else first.',
      };
    }

    await prisma.user.update({
      where: { id: target.id },
      // A suspended account's sudo window should not survive the suspension.
      data: { status, sudoUntil: status === 'SUSPENDED' ? null : undefined },
    });

    const { ip, userAgent } = await requestContext();
    await audit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: status === 'SUSPENDED' ? 'user.suspend' : 'user.restore',
      entity: 'user',
      entityId: target.id,
      summary: `${status === 'SUSPENDED' ? 'Suspended' : 'Restored'} ${target.role} account ${target.email}`,
      ip,
      userAgent,
    });

    revalidatePath('/team');
    return { ok: true, data: { id: target.id, status } };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Change a staff member's name, role, department or phone.
 *
 * Rank is checked twice: you may only edit someone whose current role you
 * could have assigned, and only move them to a role you could assign. So a Sub
 * admin can neither edit a Super admin nor promote anyone to admin. The change
 * lands on the person's next request, because getCurrentUser reads the role
 * from the database rather than from the session cookie.
 */
export async function updateTeamMemberAction(
  userId: string,
  raw: unknown
): Promise<ActionResult<{ id: string; role: Role }>> {
  try {
    const parsed = updateTeamMemberSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        ok: false,
        error: 'Check the highlighted fields.',
        fieldErrors: parsed.error.flatten().fieldErrors,
      };
    }

    const actor = await requirePermission('user', 'update');
    const d = parsed.data;

    // Editing yourself here would let an admin quietly promote or demote their
    // own account; your own details belong on your account page.
    if (userId === actor.id) {
      return { ok: false, error: 'You cannot change your own role here.' };
    }

    const target = await prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { id: true, email: true, role: true, name: true },
    });
    if (!target) return { ok: false, error: 'That account no longer exists.' };

    const allowed = assignableRoles(actor.role);
    if (!canManageAccount(actor.role, target.role)) {
      return { ok: false, error: `Your role cannot change a ${target.role} account.` };
    }
    if (!allowed.includes(d.role)) {
      return {
        ok: false,
        error: `Your role cannot make someone a ${d.role}.`,
        fieldErrors: { role: ['You cannot assign this role.'] },
      };
    }

    const demotingSuperAdmin = target.role === 'SUPER_ADMIN' && d.role !== 'SUPER_ADMIN';
    if (demotingSuperAdmin && await isLastActiveSuperAdmin(target.id)) {
      return { ok: false, error: 'That is the only active Super admin. Promote someone else first.' };
    }

    const roleChanged = target.role !== d.role;

    // Vault access was given to them in their old role.
    if (roleChanged) {
      await prisma.permissionGrant.deleteMany({
        where: { userId: target.id, resource: 'credential' },
      });
    }

    await prisma.user.update({
      where: { id: target.id },
      data: {
        name: d.name.trim(),
        phone: d.phone?.trim() || null,
        department: d.department?.trim() || null,
        role: d.role,
        // Moving a retired client login onto a staff role drops its company link.
        clientId: null,
        // Elevated access granted under the old role should not outlive it.
        ...(roleChanged ? { sudoUntil: null } : {}),
      },
    });

    const { ip, userAgent } = await requestContext();
    await audit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: roleChanged ? 'user.role_change' : 'user.update',
      entity: 'user',
      entityId: target.id,
      summary: roleChanged
        ? `Changed ${target.email} from ${target.role} to ${d.role}`
        : `Updated details for ${target.email}`,
      ip,
      userAgent,
    });

    revalidatePath('/team');
    return { ok: true, data: { id: target.id, role: d.role } };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Remove someone from the team.
 *
 * Removed, not erased: the audit log, the leads they owned and the invoices
 * they raised all point at this row, so it is marked deleted and suspended
 * instead. They vanish from the team list and cannot sign in, and adding the
 * same email again later restores the account rather than failing on it.
 */
export async function removeTeamMemberAction(
  userId: string
): Promise<ActionResult<{ id: string }>> {
  try {
    const actor = await requirePermission('user', 'delete');

    if (userId === actor.id) {
      return { ok: false, error: 'You cannot remove your own account.' };
    }

    const target = await prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { id: true, email: true, role: true, name: true },
    });
    if (!target) return { ok: false, error: 'That account no longer exists.' };

    if (!canManageAccount(actor.role, target.role)) {
      return { ok: false, error: `Your role cannot remove a ${target.role} account.` };
    }

    if (target.role === 'SUPER_ADMIN' && await isLastActiveSuperAdmin(target.id)) {
      return { ok: false, error: 'That is the only active Super admin. Promote someone else first.' };
    }

    await prisma.user.update({
      where: { id: target.id },
      data: { deletedAt: new Date(), status: 'SUSPENDED', sudoUntil: null },
    });

    const { ip, userAgent } = await requestContext();
    await audit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'user.remove',
      entity: 'user',
      entityId: target.id,
      summary: `Removed ${target.role} account ${target.email}`,
      ip,
      userAgent,
    });

    revalidatePath('/team');
    return { ok: true, data: { id: target.id } };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Set a new password for someone. Only for people whose role you could assign,
 * so a Sub admin cannot change a Super admin's password. The password is hashed
 * like any other; it cannot be read back later. Their sessions end at once.
 */
export async function setTeamMemberPasswordAction(
  userId: string,
  rawPassword: unknown
): Promise<ActionResult<{ id: string }>> {
  try {
    const password = String(rawPassword ?? '');
    if (password.length < 8) {
      return { ok: false, error: 'Use at least 8 characters.', fieldErrors: { password: ['At least 8 characters'] } };
    }
    if (password.length > 128) return { ok: false, error: 'That password is too long.' };

    const actor = await requirePermission('user', 'update');
    if (userId === actor.id) {
      return { ok: false, error: 'Change your own password from your account page.' };
    }

    const target = await prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { id: true, email: true, role: true },
    });
    if (!target) return { ok: false, error: 'That account no longer exists.' };
    if (target.role === 'CLIENT' || !assignableRoles(actor.role).includes(target.role)) {
      return { ok: false, error: `Your role cannot change a ${target.role} account's password.` };
    }

    await prisma.user.update({
      where: { id: target.id },
      data: { passwordHash: await hashPassword(password), sudoUntil: null },
    });

    const { ip, userAgent } = await requestContext();
    await audit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'user.password_set',
      entity: 'user',
      entityId: target.id,
      summary: `Set a new password for ${target.email}`,
      ip,
      userAgent,
    });

    return { ok: true, data: { id: target.id } };
  } catch (err) {
    return fail(err);
  }
}
