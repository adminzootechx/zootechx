import { describe, expect, it } from 'vitest';
import { invoiceStatusKey } from '@/lib/billing/status';

describe('invoice status on screen', () => {
  it('says an approved invoice that never went out was not sent', () => {
    expect(invoiceStatusKey('SENT', null)).toBe('NOT_SENT');
    expect(invoiceStatusKey('SENT', new Date())).toBe('SENT');
  });

  it('leaves every other status alone', () => {
    for (const status of ['DRAFT', 'PAID', 'PARTIALLY_PAID', 'OVERDUE', 'CANCELLED']) {
      expect(invoiceStatusKey(status, null)).toBe(status);
    }
  });
});
