import { describe, expect, it } from 'vitest';
import { invoiceDeleteBlock, projectDeleteBlock, sowDeleteBlock } from '@/lib/delete-rules';

const inv = { kind: 'TAX_INVOICE', status: 'DRAFT', isLocked: false, payments: 0, creditNotes: 0, convertedTo: 0 };

describe('what the admin may delete', () => {
  it('deletes an unsigned proposal, never a signed one', () => {
    expect(sowDeleteBlock({ status: 'DRAFT', hasSignature: false })).toBeNull();
    expect(sowDeleteBlock({ status: 'SENT', hasSignature: false })).toBeNull();
    expect(sowDeleteBlock({ status: 'SIGNED', hasSignature: true })).not.toBeNull();
    expect(sowDeleteBlock({ status: 'SENT', hasSignature: true })).not.toBeNull();
  });

  it('deletes a draft tax invoice, never an issued one', () => {
    expect(invoiceDeleteBlock(inv)).toBeNull();
    expect(invoiceDeleteBlock({ ...inv, status: 'SENT', isLocked: true })).toMatch(/Cancel it/);
    expect(invoiceDeleteBlock({ ...inv, isLocked: true })).not.toBeNull();
    expect(invoiceDeleteBlock({ ...inv, status: 'PAID' })).not.toBeNull();
  });

  it('deletes a proforma unless it was paid or converted', () => {
    const p = { ...inv, kind: 'PROFORMA', status: 'SENT', isLocked: true };
    expect(invoiceDeleteBlock(p)).toBeNull();
    expect(invoiceDeleteBlock({ ...p, payments: 1 })).not.toBeNull();
    expect(invoiceDeleteBlock({ ...p, convertedTo: 1 })).not.toBeNull();
  });

  it('never deletes a credit note or anything with payments', () => {
    expect(invoiceDeleteBlock({ ...inv, kind: 'CREDIT_NOTE' })).not.toBeNull();
    expect(invoiceDeleteBlock({ ...inv, payments: 2 })).not.toBeNull();
  });

  it('deletes a project only when no invoice refers to it', () => {
    expect(projectDeleteBlock({ invoices: 0 })).toBeNull();
    expect(projectDeleteBlock({ invoices: 1 })).not.toBeNull();
  });
});
