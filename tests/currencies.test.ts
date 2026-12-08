import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ALL_CURRENCY_CODES, CURRENCY_OPTIONS, POPULAR_CURRENCIES, isCurrency, searchCurrencies,
} from '@/lib/currencies';
import { sowSchema } from '@/lib/validators';
import { formatMoney } from '@/lib/billing/money';

describe('currencies', () => {
  it('lists every currency once, popular first in their order', () => {
    expect(ALL_CURRENCY_CODES.length).toBeGreaterThan(150);
    expect(new Set(ALL_CURRENCY_CODES).size).toBe(ALL_CURRENCY_CODES.length);
    expect(CURRENCY_OPTIONS.length).toBe(ALL_CURRENCY_CODES.length);
    expect(CURRENCY_OPTIONS.slice(0, POPULAR_CURRENCIES.length).map((c) => c.code)).toEqual([...POPULAR_CURRENCIES]);
    expect(CURRENCY_OPTIONS[0].code).toBe('INR');
    const rest = CURRENCY_OPTIONS.slice(POPULAR_CURRENCIES.length).map((c) => c.code);
    expect(rest).toEqual([...rest].sort());
  });

  it('matches every code the database accepts', () => {
    const schema = readFileSync('prisma/schema.prisma', 'utf8');
    const block = schema.match(/enum Currency \{([^}]*)\}/)![1];
    const inDb = block.split('\n').map((l) => l.trim()).filter(Boolean);
    expect([...inDb].sort()).toEqual([...ALL_CURRENCY_CODES].sort());
  });

  it('formats every currency without throwing', () => {
    for (const code of ALL_CURRENCY_CODES) expect(() => formatMoney('1234.5', code), code).not.toThrow();
  });

  it('finds by code or name, case ignored, exact code first', () => {
    expect(searchCurrencies('jpy')[0].code).toBe('JPY');
    expect(searchCurrencies('yen').map((c) => c.code)).toContain('JPY');
    expect(searchCurrencies('dollar').map((c) => c.code).slice(0, 3)).toEqual(['USD', 'AUD', 'CAD']);
    expect(searchCurrencies('eur')[0].code).toBe('EUR');
    expect(searchCurrencies('zzzz')).toEqual([]);
    expect(searchCurrencies('  ')).toEqual(CURRENCY_OPTIONS);
  });

  it('accepts only real codes', () => {
    expect(isCurrency('EUR')).toBe(true);
    expect(isCurrency('eur')).toBe(false);
    expect(isCurrency('XXX')).toBe(false);
    expect(isCurrency(undefined)).toBe(false);
  });

  it('lets a proposal use any currency, and nothing else', () => {
    const base = { title: 'Website', scope: 'Build the website', value: '1000', leadId: 'lead1' };
    expect(sowSchema.safeParse({ ...base, currency: 'JPY' }).success).toBe(true);
    expect(sowSchema.safeParse(base).data?.currency).toBe('INR');
    expect(sowSchema.safeParse({ ...base, currency: 'ABC' }).success).toBe(false);
  });
});
