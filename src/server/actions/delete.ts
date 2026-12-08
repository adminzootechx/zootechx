'use server';

import { revalidatePath } from 'next/cache';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { audit } from '@/lib/audit';
import { requirePermission, requestContext } from '@/lib/session';
import { invoiceDeleteBlock, projectDeleteBlock, sowDeleteBlock } from '@/lib/delete-rules';
import type { ActionResult } from './billing';

/** Admin only: deletes a proposal that nobody has signed. */
export async function deleteSowAction(sowId: string): Promise<ActionResult> {
  try {
    const user = await requirePermission('sow', 'delete');
    if (user.role !== 'SUPER_ADMIN') return { ok: false, error: 'Only the admin deletes a proposal.' };

    const sow = await prisma.sow.findUnique({
      where: { id: String(sowId) },
      select: { id: true, number: true, title: true, status: true, signature: { select: { id: true } } },
    });
    if (!sow) return { ok: false, error: 'That proposal no longer exists.' };
    const block = sowDeleteBlock({ status: sow.status, hasSignature: Boolean(sow.signature) });
    if (block) return { ok: false, error: block };

    // Only delete if it is still unsigned at this instant.
    const gone = await prisma.sow.deleteMany({ where: { id: sow.id, status: { not: 'SIGNED' }, signature: null } });
    if (gone.count === 0) return { ok: false, error: 'A signed proposal cannot be deleted.' };

    const { ip, userAgent } = await requestContext();
    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'sow.delete', entity: 'sow', entityId: sow.id,
      summary: `Deleted ${sow.number} — ${sow.title}`,
      metadata: { status: sow.status },
      ip, userAgent,
    });
    revalidatePath('/sows');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/** Admin only: deletes a proforma, or a tax invoice that was never issued. */
export async function deleteInvoiceAction(invoiceId: string): Promise<ActionResult> {
  try {
    const user = await requirePermission('invoice', 'delete');
    if (user.role !== 'SUPER_ADMIN') return { ok: false, error: 'Only the admin deletes an invoice.' };

    const result = await prisma.$transaction(async (tx) => {
      const inv = await tx.invoice.findUnique({
        where: { id: String(invoiceId) },
        select: {
          id: true, number: true, kind: true, status: true, isLocked: true,
          _count: { select: { payments: true, creditNotes: true, convertedTo: true } },
        },
      });
      if (!inv) return { error: 'That invoice no longer exists.' } as const;
      const block = invoiceDeleteBlock({
        kind: inv.kind, status: inv.status, isLocked: inv.isLocked,
        payments: inv._count.payments, creditNotes: inv._count.creditNotes, convertedTo: inv._count.convertedTo,
      });
      if (block) return { error: block } as const;
      await tx.invoice.delete({ where: { id: inv.id } });
      return { inv } as const;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if ('error' in result) return { ok: false, error: result.error };

    const { inv } = result;
    const { ip, userAgent } = await requestContext();
    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'invoice.delete', entity: 'invoice', entityId: inv.id,
      summary: `Deleted ${inv.kind === 'PROFORMA' ? 'proforma' : 'draft invoice'} ${inv.number}`,
      metadata: { kind: inv.kind, status: inv.status },
      ip, userAgent,
    });
    revalidatePath('/invoices');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/** Admin only: deletes a project that no invoice refers to. */
export async function deleteProjectAction(projectId: string): Promise<ActionResult> {
  try {
    const user = await requirePermission('project', 'delete');
    if (user.role !== 'SUPER_ADMIN') return { ok: false, error: 'Only the admin deletes a project.' };

    const result = await prisma.$transaction(async (tx) => {
      const p = await tx.project.findUnique({
        where: { id: String(projectId) },
        select: { id: true, code: true, name: true, _count: { select: { invoices: true } } },
      });
      if (!p) return { error: 'That project no longer exists.' } as const;
      const block = projectDeleteBlock({ invoices: p._count.invoices });
      if (block) return { error: block } as const;
      await tx.project.delete({ where: { id: p.id } });
      return { p } as const;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if ('error' in result) return { ok: false, error: result.error };

    const { ip, userAgent } = await requestContext();
    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'project.delete', entity: 'project', entityId: result.p.id,
      summary: `Deleted ${result.p.code} — ${result.p.name}`,
      ip, userAgent,
    });
    revalidatePath('/projects');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}
