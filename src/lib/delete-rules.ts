/**
 * What the admin may delete. Pure, so the actions, the pages and the tests
 * share one answer.
 *
 * A signed proposal is the client's agreement, and an issued tax invoice is a
 * GST record: neither is ever deleted. An issued invoice is cancelled, or
 * reversed with a credit note, instead.
 */

export function sowDeleteBlock(sow: { status: string; hasSignature: boolean }): string | null {
  if (sow.status === 'SIGNED' || sow.hasSignature) return 'A signed proposal cannot be deleted.';
  return null;
}

/**
 * A project billed on an invoice stays, so the invoice keeps pointing at it.
 * Its logs, tasks, issues and milestones go with it; hours and expenses stay,
 * no longer tied to a project.
 */
export function projectDeleteBlock(p: { invoices: number }): string | null {
  if (p.invoices > 0) return 'It has been billed on an invoice.';
  return null;
}

export function invoiceDeleteBlock(inv: {
  kind: string;
  status: string;
  isLocked: boolean;
  payments: number;
  creditNotes: number;
  convertedTo: number;
}): string | null {
  if (inv.payments > 0) return 'It has payments recorded against it.';
  if (inv.kind === 'CREDIT_NOTE') return 'A credit note cannot be deleted.';
  if (inv.kind === 'PROFORMA') {
    if (inv.convertedTo > 0) return 'It has already been turned into a tax invoice.';
    return null;
  }
  // Tax invoice
  if (inv.creditNotes > 0) return 'A credit note refers to it.';
  if (inv.isLocked || (inv.status !== 'DRAFT' && inv.status !== 'PENDING_APPROVAL')) {
    return 'An issued tax invoice cannot be deleted. Cancel it instead.';
  }
  return null;
}
