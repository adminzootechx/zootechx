import { describe, expect, it } from 'vitest';
import { canEditDescription } from '@/lib/billing/edit';

const draft = { status: 'DRAFT', isLocked: false, kind: 'TAX_INVOICE', createdById: 'sales1' };
const admin = { id: 'a', role: 'SUPER_ADMIN' as const };
const accounts = { id: 'acc1', role: 'ACCOUNTS' as const };
const sales = { id: 'sales1', role: 'SALES' as const };

describe('editing a bill description', () => {
  it('is allowed on a draft invoice or proforma', () => {
    expect(canEditDescription(admin, draft)).toBe(true);
    expect(canEditDescription(admin, { ...draft, kind: 'PROFORMA' })).toBe(true);
    expect(canEditDescription(accounts, draft)).toBe(true);
  });

  it('is refused to Sales, who no longer work on invoices', () => {
    expect(canEditDescription(sales, draft)).toBe(false);
  });

  it('is refused once issued, locked or for a credit note', () => {
    for (const status of ['SENT', 'PAID', 'PARTIALLY_PAID', 'OVERDUE', 'CANCELLED']) {
      expect(canEditDescription(admin, { ...draft, status })).toBe(false);
    }
    expect(canEditDescription(admin, { ...draft, isLocked: true })).toBe(false);
    expect(canEditDescription(admin, { ...draft, kind: 'CREDIT_NOTE' })).toBe(false);
  });

  it('is refused to developers and clients', () => {
    expect(canEditDescription({ id: 'sales1', role: 'DEVELOPER' }, draft)).toBe(false);
    expect(canEditDescription({ id: 'sales1', role: 'CLIENT' }, draft)).toBe(false);
  });
});
