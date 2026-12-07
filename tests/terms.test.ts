import { describe, expect, it } from 'vitest';
import { printableTerms } from '../src/lib/billing/terms';

describe('printableTerms', () => {
  it('drops the late-payment line', () => {
    expect(printableTerms('Payment due within 15 days. Interest @18% p.a. on overdue amounts.')).toBeNull();
  });

  it('keeps any other terms', () => {
    expect(printableTerms(
      'Payment due within 15 days of invoice date. Interest @18% p.a. applies to overdue amounts. All disputes subject to Mumbai jurisdiction.'
    )).toBe('All disputes subject to Mumbai jurisdiction.');
    expect(printableTerms('50% advance.')).toBe('50% advance.');
  });

  it('handles no terms', () => {
    expect(printableTerms(null)).toBeNull();
  });
});
