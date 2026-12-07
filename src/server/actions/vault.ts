'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/db';
import { audit } from '@/lib/audit';
import { encryptSecret, decryptSecret, maskSecret } from '@/lib/crypto';
import { verifyPassword } from '@/lib/auth';
import {
  requirePermission, requestContext, requireAuth,
  grantSudo, isSudoActive, SudoRequiredError,
} from '@/lib/session';
import { canRevealCredential, VAULT_GRANTABLE_ROLES } from '@/lib/rbac';
import { credentialSchema, credentialEditSchema, sudoSchema } from '@/lib/validators';
import type { ActionResult } from './billing';

/**
 * Credentials vault.
 *
 * Rules enforced here, not in the UI:
 *  - Secrets are never included in list queries; only `revealSecretAction`
 *    decrypts, and only for one record at a time.
 *  - Every reveal and copy writes a CredentialAccess row AND an audit entry.
 *  - CRITICAL secrets additionally require sudo mode (a password re-entry
 *    within the last 10 minutes).
 *  - A non-admin needs an explicit per-record PermissionGrant, which only a
 *    Super Admin can give or take away.
 */

function fail<T = unknown>(err: unknown): ActionResult<T> {
  return {
    ok: false,
    error: err instanceof Error ? err.message : 'Something went wrong.',
    ...(err instanceof SudoRequiredError ? { fieldErrors: { sudo: ['required'] } } : {}),
  };
}

export async function createCredentialAction(raw: unknown): Promise<ActionResult> {
  try {
    const parsed = credentialSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: 'Check the highlighted fields.', fieldErrors: parsed.error.flatten().fieldErrors };
    }

    const user = await requirePermission('credential', 'create');
    const ctx = await requestContext();
    const d = parsed.data;
    const encrypted = encryptSecret(d.secret);

    const credential = await prisma.credential.create({
      data: {
        name: d.name, description: d.description,
        category: d.category, environment: d.environment,
        username: d.username, url: d.url,
        sensitivity: d.sensitivity,
        secretCiphertext: encrypted.ciphertext,
        secretIv: encrypted.iv,
        secretAuthTag: encrypted.authTag,
        keyVersion: encrypted.keyVersion,
        clientId: d.clientId || null,
        projectId: d.projectId || null,
        ownerId: user.id,
        expiresAt: d.expiresAt ? new Date(d.expiresAt) : null,
      },
    });

    await prisma.credentialAccess.create({
      data: {
        credentialId: credential.id, userId: user.id, action: 'create',
        ip: ctx.ip, userAgent: ctx.userAgent,
      },
    });

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'credential.create', entity: 'credential', entityId: credential.id,
      summary: `Added ${d.sensitivity.toLowerCase()} credential "${d.name}" (${d.environment})`,
      ip: ctx.ip,
    });

    revalidatePath('/vault');
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Decrypt and return one secret.
 * This is the only code path that ever returns plaintext.
 */
export async function revealSecretAction(
  credentialId: string,
  reason?: string
): Promise<ActionResult<{ secret: string; masked: string }>> {
  try {
    const user = await requireAuth();
    const ctx = await requestContext();

    const credential = await prisma.credential.findFirst({
      where: { id: credentialId, deletedAt: null },
    });
    if (!credential) return { ok: false, error: 'That credential no longer exists.' };

    if (!canRevealCredential(user, credentialId)) {
      await audit({
        actorId: user.id, actorEmail: user.email, actorRole: user.role,
        action: 'credential.reveal_denied', entity: 'credential', entityId: credentialId,
        summary: `Denied reveal of "${credential.name}" — no permission`,
        ip: ctx.ip,
      });
      return { ok: false, error: 'You do not have access to this credential.' };
    }

    // CRITICAL secrets need a fresh password confirmation.
    if (credential.sensitivity === 'CRITICAL' && !isSudoActive(user)) {
      return {
        ok: false,
        error: 'Confirm your password to reveal this production secret.',
        fieldErrors: { sudo: ['required'] },
      };
    }

    const secret = decryptSecret({
      ciphertext: credential.secretCiphertext,
      iv: credential.secretIv,
      authTag: credential.secretAuthTag,
      keyVersion: credential.keyVersion,
    });

    await prisma.credentialAccess.create({
      data: {
        credentialId, userId: user.id, action: 'reveal',
        ip: ctx.ip, userAgent: ctx.userAgent,
        sudoVerified: credential.sensitivity === 'CRITICAL',
      },
    });

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'credential.reveal', entity: 'credential', entityId: credentialId,
      summary: `Revealed "${credential.name}" (${credential.environment}, ${credential.sensitivity})`,
      metadata: { reason: reason ?? null, sensitivity: credential.sensitivity },
      ip: ctx.ip, userAgent: ctx.userAgent,
    });

    return { ok: true, data: { secret, masked: maskSecret(secret) } };
  } catch (err) {
    return fail(err);
  }
}

/** Logged separately from reveal — copying puts the secret on the clipboard. */
export async function logCredentialCopyAction(credentialId: string): Promise<ActionResult> {
  try {
    const user = await requireAuth();
    const ctx = await requestContext();
    if (!canRevealCredential(user, credentialId)) {
      return { ok: false, error: 'You do not have access to this credential.' };
    }
    const credential = await prisma.credential.findFirstOrThrow({
      where: { id: credentialId, deletedAt: null },
      select: { name: true },
    });

    await prisma.credentialAccess.create({
      data: { credentialId, userId: user.id, action: 'copy', ip: ctx.ip, userAgent: ctx.userAgent },
    });

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'credential.copy', entity: 'credential', entityId: credentialId,
      summary: `Copied "${credential.name}" to clipboard`,
      ip: ctx.ip,
    });

    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

const SUDO_MAX_FAILURES = 5;
const SUDO_WINDOW_MS = 15 * 60_000;

/** Sudo mode: re-enter the password to unlock CRITICAL reveals for 10 minutes. */
export async function enterSudoModeAction(raw: unknown): Promise<ActionResult<{ until: string }>> {
  try {
    const parsed = sudoSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: 'Enter your password.' };
    }

    const user = await requireAuth();

    // Counted from the audit log rather than memory, so the limit holds across
    // every server instance and restart.
    const recentFailures = await prisma.auditLog.count({
      where: {
        actorId: user.id, action: 'auth.sudo_failed',
        createdAt: { gt: new Date(Date.now() - SUDO_WINDOW_MS) },
      },
    });
    if (recentFailures >= SUDO_MAX_FAILURES) {
      return { ok: false, error: 'Too many wrong passwords. Try again in 15 minutes.' };
    }

    const record = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { passwordHash: true },
    });

    if (!record.passwordHash || !(await verifyPassword(parsed.data.password, record.passwordHash))) {
      const ctx = await requestContext();
      await audit({
        actorId: user.id, actorEmail: user.email, actorRole: user.role,
        action: 'auth.sudo_failed', entity: 'user', entityId: user.id,
        summary: 'Failed sudo re-authentication attempt',
        ip: ctx.ip,
      });
      return { ok: false, error: 'That password is not correct.' };
    }

    const until = await grantSudo(user.id);

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'auth.sudo_granted', entity: 'user', entityId: user.id,
      summary: `Sudo mode granted until ${until.toISOString()}`,
    });

    revalidatePath('/vault');
    return { ok: true, data: { until: until.toISOString() } };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteCredentialAction(id: string): Promise<ActionResult> {
  try {
    const user = await requirePermission('credential', 'delete');
    const ctx = await requestContext();

    const existing = await prisma.credential.findFirst({
      where: { id: String(id), deletedAt: null },
      select: { id: true },
    });
    if (!existing) return { ok: false, error: 'That credential no longer exists.' };

    // Kept as a soft delete so the access history still has something to
    // point at; the grants go, so nobody keeps access to a removed secret.
    const [credential] = await prisma.$transaction([
      prisma.credential.update({ where: { id: existing.id }, data: { deletedAt: new Date() } }),
      prisma.permissionGrant.deleteMany({ where: { resource: 'credential', resourceId: existing.id } }),
    ]);

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'credential.delete', entity: 'credential', entityId: id,
      summary: `Deleted credential "${credential.name}"`,
      ip: ctx.ip,
    });

    revalidatePath('/vault');
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Change a credential's details, and its secret when a new one is given. */
export async function updateCredentialAction(id: string, raw: unknown): Promise<ActionResult> {
  try {
    const parsed = credentialEditSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: 'Check the highlighted fields.', fieldErrors: parsed.error.flatten().fieldErrors };
    }

    const user = await requirePermission('credential', 'update');
    const ctx = await requestContext();
    const d = parsed.data;

    const existing = await prisma.credential.findFirst({
      where: { id: String(id), deletedAt: null },
      select: { id: true },
    });
    if (!existing) return { ok: false, error: 'That credential no longer exists.' };

    const newSecret = d.secret?.trim() ? d.secret : null;
    const encrypted = newSecret ? encryptSecret(newSecret) : null;

    const credential = await prisma.credential.update({
      where: { id: existing.id },
      data: {
        name: d.name,
        category: d.category,
        environment: d.environment,
        username: d.username?.trim() || null,
        url: d.url?.trim() || null,
        sensitivity: d.sensitivity,
        ...(encrypted
          ? {
              secretCiphertext: encrypted.ciphertext,
              secretIv: encrypted.iv,
              secretAuthTag: encrypted.authTag,
              keyVersion: encrypted.keyVersion,
              rotatedAt: new Date(),
            }
          : {}),
      },
    });

    await prisma.credentialAccess.create({
      data: {
        credentialId: credential.id, userId: user.id, action: encrypted ? 'rotate' : 'update',
        ip: ctx.ip, userAgent: ctx.userAgent,
      },
    });

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'credential.update', entity: 'credential', entityId: credential.id,
      summary: `Edited credential "${credential.name}"${encrypted ? ' and replaced its secret' : ''}`,
      ip: ctx.ip,
    });

    revalidatePath('/vault');
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Give or take away one person's access to one secret. */
export async function setCredentialAccessAction(
  credentialId: string,
  userId: string,
  allowed: boolean
): Promise<ActionResult> {
  try {
    const user = await requirePermission('credential', 'assign');
    const ctx = await requestContext();

    const [credential, target] = await Promise.all([
      prisma.credential.findFirst({
        where: { id: String(credentialId), deletedAt: null },
        select: { id: true, name: true },
      }),
      prisma.user.findFirst({
        where: { id: String(userId), deletedAt: null, role: { in: VAULT_GRANTABLE_ROLES } },
        select: { id: true, email: true },
      }),
    ]);
    if (!credential) return { ok: false, error: 'That credential no longer exists.' };
    if (!target) return { ok: false, error: 'That person cannot be given vault access.' };

    const grant = {
      userId: target.id, resource: 'credential', resourceId: credential.id, action: 'reveal',
    };

    if (allowed) {
      await prisma.permissionGrant.upsert({
        where: { userId_resource_resourceId_action: grant },
        create: { ...grant, grantedById: user.id },
        update: { grantedById: user.id, expiresAt: null },
      });
    } else {
      await prisma.permissionGrant.deleteMany({ where: grant });
    }

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: allowed ? 'credential.access_grant' : 'credential.access_revoke',
      entity: 'credential', entityId: credential.id,
      summary: `${allowed ? 'Gave' : 'Removed'} ${target.email} access to "${credential.name}"`,
      ip: ctx.ip,
    });

    revalidatePath('/vault');
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
