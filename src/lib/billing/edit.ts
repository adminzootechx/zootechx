/**
 * Who may reword a line on a bill, and when. Pure, so the page and the server
 * action share one answer.
 *
 * Only a draft: once an invoice or proforma has gone out, the client holds a
 * copy, and the stored record has to keep matching it.
 */
import { can, type Actor } from '@/lib/rbac';

export function canEditDescription(
  user: Actor,
  invoice: { status: string; isLocked: boolean; kind: string; createdById: string | null }
): boolean {
  if (invoice.status !== 'DRAFT' || invoice.isLocked) return false;
  if (invoice.kind !== 'TAX_INVOICE' && invoice.kind !== 'PROFORMA') return false;
  // Admins, or whoever raised the draft and may still raise invoices.
  return can(user, 'invoice', 'update')
    || (can(user, 'invoice', 'create') && invoice.createdById === user.id);
}
