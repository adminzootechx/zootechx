import { describe, it, expect } from 'vitest';
import { splitAcrossLines } from '@/lib/billing/invoice-service';
import { passwordVersion } from '@/lib/password-version';
import { formatMoney, amountInWords } from '@/lib/billing/money';

describe('several lines on one invoice', () => {
  it('keeps one line when none are given', () => {
    expect(splitAcrossLines(100000n, [])).toEqual([{ description: '', amount: 100000n }]);
  });
  it('shares the taxable value and always adds up exactly', () => {
    const out = splitAcrossLines(100000n, [
      { description: 'A', entered: 1n }, { description: 'B', entered: 1n }, { description: 'C', entered: 1n },
    ]);
    expect(out.map((l) => l.amount)).toEqual([33333n, 33333n, 33334n]);
    expect(out.reduce((s, l) => s + l.amount, 0n)).toBe(100000n);
  });
  it('follows what was entered on each line', () => {
    const out = splitAcrossLines(84746n, [{ description: 'A', entered: 75000n }, { description: 'B', entered: 25000n }]);
    expect(out[0].amount).toBe(63559n);
    expect(out[0].amount + out[1].amount).toBe(84746n);
  });
});

describe('password version', () => {
  it('changes when the password hash changes', () => {
    expect(passwordVersion('hash-a')).not.toBe(passwordVersion('hash-b'));
    expect(passwordVersion('hash-a')).toBe(passwordVersion('hash-a'));
  });
});

describe('other currencies', () => {
  it('format with their own code', () => {
    expect(formatMoney('10', 'EUR')).toContain('€');
    expect(amountInWords(1000n, 'EUR')).toBe('EUR Ten Only');
  });
});
