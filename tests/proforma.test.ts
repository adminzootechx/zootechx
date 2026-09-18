import { describe, it, expect } from 'vitest';
import { quickInvoiceSchema } from '@/lib/validators';
import { documentTitle } from '@/lib/pdf/invoice-pdf';

/**
 * A proforma asks a client for money before the sale is billed. It is not a tax
 * invoice: no GST is owed on it, it is not revenue, and it is never chased as
 * overdue. The document has to say so on its face, because a client's accounts
 * team will treat anything headed "Tax Invoice" as claimable input credit.
 */
const base = { clientId: 'c1', amount: '10000' };

describe('choosing the document', () => {
  it('bills a sale unless told otherwise', () => {
    const parsed = quickInvoiceSchema.parse(base);
    expect(parsed.kind).toBe('TAX_INVOICE');
  });

  it('takes a proforma when asked', () => {
    expect(quickInvoiceSchema.parse({ ...base, kind: 'PROFORMA' }).kind).toBe('PROFORMA');
  });

  /**
   * A credit note reverses a sale and is only ever raised from an existing
   * invoice, so it must not be something the create form can produce.
   */
  it('refuses a credit note from the create form', () => {
    expect(quickInvoiceSchema.safeParse({ ...base, kind: 'CREDIT_NOTE' }).success).toBe(false);
  });
});

describe('what the PDF calls itself', () => {
  const doc = (over: Record<string, unknown>) =>
    documentTitle({ kind: 'TAX_INVOICE', taxTreatment: 'INTRA_STATE', ...over } as never);

  it('heads a proforma as a proforma, whether or not GST is shown', () => {
    expect(doc({ kind: 'PROFORMA' })).toBe('PROFORMA INVOICE');
    expect(doc({ kind: 'PROFORMA', taxTreatment: 'EXEMPT' })).toBe('PROFORMA INVOICE');
  });

  it('still calls an exempt sale a bill of supply', () => {
    expect(doc({ taxTreatment: 'EXEMPT' })).toBe('BILL OF SUPPLY');
  });

  it('heads a taxed sale a tax invoice', () => {
    expect(doc({})).toBe('TAX INVOICE');
  });

  it('heads a reversal a credit note', () => {
    expect(doc({ kind: 'CREDIT_NOTE' })).toBe('CREDIT NOTE');
  });
});
