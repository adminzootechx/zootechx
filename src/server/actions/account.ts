'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/db';
import { audit } from '@/lib/audit';
import { hashPassword, verifyPassword } from '@/lib/auth';
import { requestContext, requireAuth } from '@/lib/session';
import { changePasswordSchema, resetPasswordSchema } from '@/lib/validators';
import { createResetToken, isResetTokenValid, readResetToken } from '@/lib/password-reset';
import { queueEmail, deliverMessage } from '@/lib/jobs/outbound';
import type { ActionResult } from './billing';

/**
 * Your own account.
 *
 * Every account in this app starts with a password an administrator chose and
 * still knows — there is no invitation email to set one privately. Without a
 * way to change it, "one account per person" is a filing convention rather
 * than an access control: the audit log names someone who never held their own
 * credentials alone.
 */
export async function changeMyPasswordAction(raw: unknown): Promise<ActionResult> {
  try {
    const parsed = changePasswordSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        ok: false,
        error: 'Check the highlighted fields.',
        fieldErrors: parsed.error.flatten().fieldErrors,
      };
    }

    // requireAuth, not requirePermission: this is the one thing every role can
    // do, including a client portal account.
    const me = await requireAuth();

    const record = await prisma.user.findUnique({
      where: { id: me.id },
      select: { passwordHash: true },
    });

    if (!record?.passwordHash) {
      return {
        ok: false,
        error: 'This account has no password set. Ask an administrator to set one.',
      };
    }

    if (!(await verifyPassword(parsed.data.currentPassword, record.passwordHash))) {
      return {
        ok: false,
        error: 'That is not your current password.',
        fieldErrors: { currentPassword: ['Incorrect password'] },
      };
    }

    await prisma.user.update({
      where: { id: me.id },
      data: {
        passwordHash: await hashPassword(parsed.data.newPassword),
        // Any sudo window was granted against the old password.
        sudoUntil: null,
      },
    });

    const { ip, userAgent } = await requestContext();
    await audit({
      actorId: me.id,
      actorEmail: me.email,
      actorRole: me.role,
      action: 'user.password_change',
      entity: 'user',
      entityId: me.id,
      summary: `${me.name} changed their own password`,
      ip,
      userAgent,
    });

    revalidatePath('/account');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' };
  }
}

// ---------- Forgotten password ----------

const RESET_REQUESTS_PER_HOUR = 3;

/**
 * Email a reset link. Always answers the same way, so the form cannot be used
 * to find out which addresses have accounts.
 */
export async function requestPasswordResetAction(rawEmail: unknown): Promise<ActionResult> {
  try {
    const email = String(rawEmail ?? '').toLowerCase().trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ok: false, error: 'Enter your email address.' };
    }

    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true, role: true, status: true, deletedAt: true, passwordHash: true },
    });
    if (!user || user.deletedAt || user.status === 'SUSPENDED') return { ok: true };

    // Counted from the audit log so the limit holds on every server instance.
    const recent = await prisma.auditLog.count({
      where: {
        actorId: user.id, action: 'user.password_reset_requested',
        createdAt: { gt: new Date(Date.now() - 60 * 60_000) },
      },
    });
    if (recent >= RESET_REQUESTS_PER_HOUR) return { ok: true };

    const base = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
    const link = `${base}/login/reset?token=${createResetToken(user.id, user.passwordHash)}`;

    const message = await queueEmail({
      to: user.email,
      subject: 'Reset your ZootechX password',
      html: `
        <p>Hi ${user.name.split(' ')[0]},</p>
        <p>Someone asked to reset the password for your ZootechX account.
        Use the link below within the next hour to choose a new one.</p>
        <p><a href="${link}">Choose a new password</a></p>
        <p>If this was not you, ignore this email and your password stays the same.</p>`,
      entity: 'user',
      entityId: user.id,
    });
    // Sent now, not at the next scheduled run.
    await deliverMessage(message.id);

    const { ip, userAgent } = await requestContext();
    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'user.password_reset_requested', entity: 'user', entityId: user.id,
      summary: `Password reset link sent to ${user.email}`,
      ip, userAgent,
    });

    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' };
  }
}

/** Set a new password from a reset link. */
export async function resetPasswordAction(raw: unknown): Promise<ActionResult> {
  try {
    const parsed = resetPasswordSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: 'Check the highlighted fields.', fieldErrors: parsed.error.flatten().fieldErrors };
    }

    const expired = 'This link has expired or was already used. Ask for a new one.';
    const parts = readResetToken(parsed.data.token);
    if (!parts) return { ok: false, error: expired };

    const user = await prisma.user.findUnique({
      where: { id: parts.userId },
      select: { id: true, name: true, email: true, role: true, status: true, deletedAt: true, passwordHash: true },
    });
    if (!user || user.deletedAt || user.status === 'SUSPENDED') return { ok: false, error: expired };
    if (!isResetTokenValid(parsed.data.token, user.passwordHash)) return { ok: false, error: expired };

    // Changing the hash also ends every existing session and this link.
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(parsed.data.newPassword), sudoUntil: null },
    });

    const { ip, userAgent } = await requestContext();
    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'user.password_reset', entity: 'user', entityId: user.id,
      summary: `${user.name} reset their password from an emailed link`,
      ip, userAgent,
    });

    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' };
  }
}
