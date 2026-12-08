import { describe, expect, it } from 'vitest';
import { resolveFxRate } from '@/lib/billing/invoice-service';
import { inRupees } from '@/lib/billing/money';

describe('exchange rate on an invoice', () => {
  it('is 1 for rupees, whatever was typed', () => {
    expect(resolveFxRate('INR')).toBe(1);
    expect(resolveFxRate('INR', '90')).toBe(1);
  });

  it('uses the rate typed for any other currency', () => {
    expect(resolveFxRate('EUR', '90.25')).toBe(90.25);
    expect(resolveFxRate('AED', '23.6')).toBe(23.6);
  });

  it('falls back to the configured rate for USD only', () => {
    expect(resolveFxRate('USD')).toBeGreaterThan(0);
    expect(() => resolveFxRate('EUR')).toThrow(/rupees/);
  });

  it('refuses a rate that is not a positive number', () => {
    expect(() => resolveFxRate('EUR', 'abc')).toThrow();
    expect(() => resolveFxRate('EUR', '0')).toThrow();
    expect(() => resolveFxRate('EUR', '-5')).toThrow();
  });

  it('adds invoices in different currencies up in rupees', () => {
    expect(inRupees('100', '90')).toBe(9000);
    expect(inRupees('500', '1')).toBe(500);
    expect(inRupees('500', null)).toBe(500);
  });
});
